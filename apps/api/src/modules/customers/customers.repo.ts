/**
 * SWA Module 7 (Customers): SQL only. See CLAUDE.md §4.
 *
 * The repo applies the `CustomerAccess` it is handed and decides nothing itself:
 *  - `access.warehouseIds === null`  -> no warehouse predicate (scope `all`, or a Main Warehouse
 *    Admin with no assigned warehouse, who sees all four - warehouseScope.ts),
 *  - `access.denyAll`                -> `FALSE` (fail closed),
 *  - otherwise                       -> the BR-91 visibility predicate for customers and the
 *    BR-91g `orders.warehouse_id` predicate for the order-derived sub-resources.
 * Customer-level visibility is an EXPLICIT predicate in every query, never `scopedWhere` (which
 * has no notion of "customer seen at this warehouse").
 *
 * Every function takes an `Executor` first so the service can compose them in one transaction.
 * snake_case never leaves this file; values are always positional parameters.
 */
import type { Executor } from '../../db/pool.js';
import {
  toWalletTransactionResponse,
  type WalletTransactionRow,
} from '../wallet/wallet.repo.js';
import type { CustomerAccess, NameKey, SortKey, TimeKey } from './customers.policy.js';
import type {
  AdminWalletTransaction,
  CustomerDashboardPeriod,
  CustomerRegistrationTrendBucket,
  CustomerSegment,
  CustomerSort,
  CustomerStatusFilter,
} from './customers.schema.js';
import type { GstRecordStatus } from './gstRecord.js';

// ---------------------------------------------------------------------------
// Domain rows handed to the service (unmasked; the service's serializers mask)
// ---------------------------------------------------------------------------
export interface CustomerRow {
  id: string;
  userId: string;
  customerCode: string;
  customerType: 'RETAIL' | 'B2B' | 'HORECA';
  businessName: string | null;
  businessType: string | null;
  gstin: string | null;
  gstVerified: boolean;
  preferredWarehouseId: string | null;
  fullName: string;
  mobile: string;
  email: string | null;
  totalOrders: number;
  lifetimeValue: string;
  lastOrderAt: string | null;
  lastActivityAt: string | null;
  isActive: boolean;
  isNew: boolean;
  createdAt: string;
  /** BR-323 business contact and GST registration details (migration 0265). */
  contactPerson: string | null;
  businessPhone: string | null;
  businessEmail: string | null;
  registeredBusinessName: string | null;
  gstRegisteredAddress: string | null;
  /** BR-323: the live `customer_addresses` row `customers.billing_address_id` points at, or null. */
  businessAddress: AddressRow | null;
  /** `customers.updated_at`, or `created_at` when never updated. */
  updatedAt: string;
}

/** A row of the customer list: the customer plus its BR-115 counts and keyset value. */
export interface CustomerListRow extends CustomerRow {
  /** Return requests `/issues` would list for the same access (confined through the order). */
  issueCount: number;
  /** Support tickets `/support-tickets` would list (by customer, as that route reads them). */
  ticketCount: number;
  /** The row's value of the active sort key, printed for the keyset cursor (BR-115). */
  sortCursor: string;
}

export interface AddressRow {
  id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  pincode: string;
  isDefault: boolean;
}

export interface PurchaseRow {
  orderId: string;
  orderNumber: string;
  channel: string;
  warehouseId: string;
  itemId: string;
  productId: string;
  productName: string;
  grade: string;
  qtyKg: string;
  unitPrice: string;
  lineTotal: string;
  purchasedAt: string;
  cursorTs: string;
}

export interface OrderRow {
  id: string;
  orderNumber: string;
  channel: string;
  status: string;
  paymentStatus: string;
  paymentMethod: string | null;
  warehouseId: string;
  itemCount: number;
  totalAmount: string;
  invoiceNumber: string | null;
  placedAt: string;
  completedAt: string | null;
  cursorTs: string;
}

/**
 * BR-129 (UNCONFIRMED): the ledger types that are the customer USING wallet money: paying for an
 * order or a subscription. Excluded from "used": an ADJUSTMENT debit (a correction, not a purchase)
 * and PAYOUT_DEBIT (a farmer withdrawal; never on a customer wallet). Refunds are not netted out:
 * an ORDER_REFUND is a CREDIT and counts in the credited total.
 */
export const WALLET_USAGE_TYPES = ['ORDER_DEBIT', 'SUBSCRIPTION_DEBIT'] as const;

/** BR-91e / BR-91j: the list summary as counted in SQL, one figure per `customers.customer_type`. */
export interface CustomerSummaryCounts {
  total: number;
  active: number;
  new: number;
  retail: number;
  b2b: number;
  horeca: number;
  /** BR-323: B2B/HORECA customers whose GST & business record is INCOMPLETE (`GST_INCOMPLETE_SQL`). */
  businessIncomplete: number;
}

export interface WalletSummaryRow {
  walletId: string;
  status: string;
  currency: string;
  /** Sum of the ledger (credits minus debits), NUMERIC as text. */
  ledgerBalance: string;
  /** BR-129: SUM of every CREDIT row, integer paise as text (bigint never passes through a float). */
  totalCreditedPaise: string;
  /** BR-129: SUM of the usage DEBIT rows (`WALLET_USAGE_TYPES`), integer paise as text. */
  totalUsedPaise: string;
  transactionCount: number;
  lastTransactionAt: string | null;
}

export interface WalletTxnRow {
  txn: AdminWalletTransaction;
  cursorTs: string;
}

export interface IssueRow {
  id: string;
  orderId: string | null;
  orderNumber: string | null;
  status: string;
  reason: string | null;
  /** Null until at least one item has an accepted quantity (inspection). */
  refundAmount: string | null;
  createdAt: string;
  resolvedAt: string | null;
  cursorTs: string;
}

export interface TicketRow {
  id: string;
  ticketNumber: string;
  orderId: string | null;
  category: string;
  subject: string;
  description: string | null;
  status: string;
  priority: string;
  /** BR-329: `support_tickets.assigned_to`, and that user's `full_name` (null while unassigned). */
  assignedToUserId: string | null;
  assignedToName: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  cursorTs: string;
}

/** BR-328: a ticket of the central inbox, with the customer it belongs to (name and code only, BR-92). */
export interface InboxTicketRow extends TicketRow {
  customerId: string;
  customerName: string;
  customerCode: string;
}

export interface ListAllTicketsArgs {
  access: CustomerAccess;
  /** A stored `support_tickets.status` value (the service maps the API vocabulary). */
  status?: string;
  /** BR-329: absent = any assignee; null = unassigned only; a user id = that admin's tickets only. */
  assignedTo?: string | null;
  after?: TimeKey;
  limit: number;
}

export interface MessageRow {
  id: string;
  ticketId: string;
  senderUserId: string | null;
  senderRole: string;
  body: string;
  isInternal: boolean;
  attachmentKey: string | null;
  createdAt: string;
}

export interface ListCustomersArgs {
  access: CustomerAccess;
  windowDays: number;
  q?: string;
  status?: CustomerStatusFilter;
  /** BR-115 purchase filters: one qualifying purchase line must match every one given. */
  crop?: string;
  grade?: string;
  /** Inclusive Asia/Kolkata days of `orders.placed_at`. */
  from?: string;
  to?: string;
  /** BR-323: RETAIL only, or B2B + HORECA only. */
  segment?: CustomerSegment;
  /** BR-323: business customers whose record is RECORDED / INCOMPLETE (`GST_INCOMPLETE_SQL`). */
  gstRecord?: GstRecordStatus;
  /** Default `name`. */
  sort?: CustomerSort;
  /** Keyset for the default `name` sort (the pre-BR-115 cursor). */
  after?: NameKey;
  /** Keyset for every other sort; its `sort` must equal `sort`. */
  afterSort?: SortKey;
  limit: number;
}

export interface PageArgs<K> {
  access: CustomerAccess;
  after?: K;
  limit: number;
}

export interface Fetched<T> {
  rows: T[];
  hasMore: boolean;
}

export interface CustomerDashboardRow {
  total: number;
  individual: number;
  business: number;
  detailsPending: number;
  newRegistrations: number;
  recentOrders: number;
  registrationsTrend: CustomerRegistrationTrendBucket[];
}

export interface CustomersRepo {
  /** `system_config.active_customer_window_days`, or null when missing or not a non-negative integer. */
  readActiveWindowDays(db: Executor): Promise<number | null>;
  listCustomers(db: Executor, args: ListCustomersArgs): Promise<Fetched<CustomerListRow>>;
  /** BR-91e / BR-91j: counts over the whole visible set (never the page or the list filters). */
  summarize(db: Executor, access: CustomerAccess, windowDays: number): Promise<CustomerSummaryCounts>;
  dashboard(db: Executor, access: CustomerAccess, period: CustomerDashboardPeriod): Promise<CustomerDashboardRow>;
  findCustomer(db: Executor, customerId: string, access: CustomerAccess, windowDays: number): Promise<CustomerRow | null>;
  /** BR-91: is the customer inside the access? Used by every sub-resource before it reads. */
  isVisible(db: Executor, customerId: string, access: CustomerAccess): Promise<boolean>;
  listAddresses(db: Executor, customerId: string): Promise<AddressRow[]>;
  listPurchases(db: Executor, customerId: string, args: PageArgs<TimeKey>): Promise<Fetched<PurchaseRow>>;
  listOrders(db: Executor, customerId: string, args: PageArgs<TimeKey>): Promise<Fetched<OrderRow>>;
  findWallet(db: Executor, customerId: string): Promise<WalletSummaryRow | null>;
  listWalletTransactions(db: Executor, walletId: string, after: TimeKey | undefined, limit: number): Promise<Fetched<WalletTxnRow>>;
  findWalletTransaction(db: Executor, walletId: string, txnId: string): Promise<AdminWalletTransaction | null>;
  listIssues(db: Executor, customerId: string, args: PageArgs<TimeKey>): Promise<Fetched<IssueRow>>;
  listTickets(db: Executor, customerId: string, after: TimeKey | undefined, limit: number): Promise<Fetched<TicketRow>>;
  /**
   * BR-328: every CUSTOMER ticket whose customer is inside the access (the BR-91 predicate), newest
   * first. Farmer tickets in the same table (customer_id NULL) are never listed.
   */
  listAllTickets(db: Executor, args: ListAllTicketsArgs): Promise<Fetched<InboxTicketRow>>;
  findTicket(db: Executor, customerId: string, ticketId: string, forUpdate?: boolean): Promise<TicketRow | null>;
  /**
   * BR-329: set (or clear, with null) `support_tickets.assigned_to` and bump `updated_at`, for the
   * ticket only when it is this customer's. False when no such row.
   */
  updateTicketAssignment(db: Executor, customerId: string, ticketId: string, assignedToUserId: string | null): Promise<boolean>;
  /** BR-329: an ACTIVE, live user holding a current role that grants `permissionCode` at a scope other than none. */
  userHoldsPermission(db: Executor, userId: string, permissionCode: string): Promise<boolean>;
  /** Oldest first. */
  listMessages(db: Executor, ticketIds: string[]): Promise<MessageRow[]>;
  /**
   * The farmer-identity redaction list for a customer's tickets (BR-97): farmer id, TOHFA farmer
   * code, farmer name, farmer and farm village, farm name, farm survey number (FMB, BR-16), farm
   * centroid and the batch codes of every farmer whose batch reached this customer's orders (and
   * the ticket's own order), plus each such farmer's mobile in `phones`.
   */
  farmerIdentityTerms(
    db: Executor,
    customerId: string,
    orderIds: string[],
  ): Promise<{ terms: string[]; personNames: string[]; phones?: string[] }>;
  /** The customer's stored mobile and e-mail, for masking them in ticket text (BR-92a, BR-97g). Null if no such customer. */
  customerContact(db: Executor, customerId: string): Promise<{ mobile: string; email: string | null } | null>;
  insertMessage(
    db: Executor,
    input: { ticketId: string; senderUserId: string; body: string; attachmentKey: string | null },
  ): Promise<{ id: string; createdAt: string }>;
  findLiveUserByMobile(db: Executor, mobile: string): Promise<{ id: string; userType: string; status: string; fullName: string } | null>;
  /** BR-160g: the live user holding this email, case-insensitively (the `uq_users_email_live` predicate). */
  findLiveUserByEmail(db: Executor, email: string): Promise<{ id: string } | null>;
  findLiveCustomerByUserId(db: Executor, userId: string): Promise<string | null>;
  findLiveRolesByUserId(db: Executor, userId: string): Promise<string[]>;
  hasLiveFarmer(db: Executor, userId: string): Promise<boolean>;
  insertUser(db: Executor, data: { mobile: string; fullName: string; email?: string | null | undefined }): Promise<string>;
  assignCustomerRole(db: Executor, userId: string): Promise<void>;
  generateCustomerCode(db: Executor): Promise<string>;
  insertCustomer(
    db: Executor,
    data: {
      userId: string;
      customerCode: string;
      customerType: 'RETAIL' | 'B2B' | 'HORECA';
      businessName?: string | null | undefined;
      businessType?: string | null | undefined;
      gstin?: string | null | undefined;
      preferredWarehouseId?: string | null | undefined;
    },
  ): Promise<string>;
  insertCustomerAddress(
    db: Executor,
    data: {
      customerId: string;
      label?: string | null | undefined;
      line1: string;
      line2?: string | null | undefined;
      city: string;
      district?: string | null | undefined;
      state?: string | null | undefined;
      pincode: string;
      isDefault: boolean;
    },
  ): Promise<string>;
  setDefaultAddress(db: Executor, customerId: string, addressId: string): Promise<void>;
  createWallet(db: Executor, customerId: string): Promise<string>;
  findCustomerGstinConflict(db: Executor, gstin: string, excludeCustomerId?: string): Promise<boolean>;
  checkWarehouseActive(db: Executor, warehouseId: string): Promise<boolean>;
  getCustomerById(db: Executor, customerId: string): Promise<CustomerRow | null>;
  updateCustomer(
    db: Executor,
    customerId: string,
    data: {
      customerType?: 'RETAIL' | 'B2B' | 'HORECA' | undefined;
      businessName?: string | null | undefined;
      businessType?: string | null | undefined;
      gstin?: string | null | undefined;
      gstVerified?: boolean | undefined;
      preferredWarehouseId?: string | null | undefined;
      contactPerson?: string | null | undefined;
      businessPhone?: string | null | undefined;
      businessEmail?: string | null | undefined;
      registeredBusinessName?: string | null | undefined;
      gstRegisteredAddress?: string | null | undefined;
      billingAddressId?: string | null | undefined;
    },
  ): Promise<void>;
  /** BR-323 rule 10: ISSUED / CREDIT_NOTED invoices of the customer, credit notes excluded. */
  countIssuedInvoices(db: Executor, customerId: string): Promise<number>;
  /**
   * BR-323 rule 7: soft-delete a replaced billing address row, but only when it is not the default
   * address and no order delivers to it (an order's address is never rewritten). Otherwise a no-op.
   */
  retireBillingAddress(db: Executor, customerId: string, addressId: string): Promise<void>;
  updateUser(db: Executor, userId: string, data: { fullName?: string | undefined; email?: string | null | undefined }): Promise<void>;
}

// ---------------------------------------------------------------------------
// SQL helpers
// ---------------------------------------------------------------------------
/** Microsecond UTC text used for keyset cursors (millisecond `Date`s would skip rows). */
const microTs = (column: string): string => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const iso = (value: Date | null): string | null => (value === null ? null : value.toISOString());

type Add = (value: unknown) => string;

function params(): { values: unknown[]; add: Add } {
  const values: unknown[] = [];
  return {
    values,
    add: (value) => {
      values.push(value);
      return `$${values.length}`;
    },
  };
}

/**
 * BR-91 / owner decision D8: visible iff the customer has an order or a top-up at one of the
 * warehouses, or prefers one of them. `alias` is the `customers` alias.
 */
function customerVisibility(access: CustomerAccess, alias: string, add: Add): string {
  if (access.denyAll) return 'FALSE';
  if (access.warehouseIds === null) return 'TRUE';
  const wh = add(access.warehouseIds);
  return `(
      ${alias}.preferred_warehouse_id = ANY(${wh}::uuid[])
      OR EXISTS (SELECT 1 FROM orders vo WHERE vo.customer_id = ${alias}.id AND vo.warehouse_id = ANY(${wh}::uuid[]))
      OR EXISTS (
        SELECT 1 FROM topups vt
         WHERE vt.warehouse_id = ANY(${wh}::uuid[])
           AND (vt.customer_id = ${alias}.id
                OR vt.wallet_id IN (SELECT vw.id FROM wallets vw WHERE vw.customer_id = ${alias}.id))
      )
    )`;
}

/** BR-91g: order-derived rows are confined to the warehouses for an `own` actor. */
function warehouseConfinement(access: CustomerAccess, column: string, add: Add): string {
  if (access.denyAll) return 'FALSE';
  if (access.warehouseIds === null) return 'TRUE';
  return `${column} = ANY(${add(access.warehouseIds)}::uuid[])`;
}

function timeKeyCondition(after: TimeKey | undefined, tsColumn: string, idColumn: string, add: Add): string {
  if (after === undefined) return 'TRUE';
  return `(${tsColumn}, ${idColumn}) < (${add(after.ts)}::timestamptz, ${add(after.id)}::uuid)`;
}

function fetched<T>(rows: T[], limit: number): Fetched<T> {
  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

/** `%` and `_` in a search term are literal (openapi `q`). */
const likeEscape = (term: string): string => term.replace(/[\\%_]/g, (c) => `\\${c}`);

interface CustomerDbRow {
  id: string;
  user_id: string;
  customer_code: string;
  customer_type: 'RETAIL' | 'B2B' | 'HORECA';
  business_name: string | null;
  business_type: string | null;
  gstin: string | null;
  gst_verified: boolean;
  preferred_warehouse_id: string | null;
  full_name: string;
  mobile: string;
  email: string | null;
  total_orders: number;
  lifetime_value: string;
  last_order_at: Date | null;
  last_activity_at: Date | null;
  is_active: boolean;
  is_new: boolean;
  created_at: Date;
  contact_person: string | null;
  business_phone: string | null;
  business_email: string | null;
  registered_business_name: string | null;
  gst_registered_address: string | null;
  /** json_build_object of the billing address row (camelCase keys), or null. */
  business_address: AddressRow | null;
  updated_at: Date;
}

function toCustomer(row: CustomerDbRow): CustomerRow {
  return {
    id: row.id,
    userId: row.user_id,
    customerCode: row.customer_code,
    customerType: row.customer_type,
    businessName: row.business_name,
    businessType: row.business_type,
    gstin: row.gstin,
    gstVerified: row.gst_verified,
    preferredWarehouseId: row.preferred_warehouse_id,
    fullName: row.full_name,
    mobile: row.mobile,
    email: row.email,
    totalOrders: row.total_orders,
    lifetimeValue: row.lifetime_value,
    lastOrderAt: iso(row.last_order_at),
    lastActivityAt: iso(row.last_activity_at),
    isActive: row.is_active,
    isNew: row.is_new,
    createdAt: row.created_at.toISOString(),
    contactPerson: row.contact_person,
    businessPhone: row.business_phone,
    businessEmail: row.business_email,
    registeredBusinessName: row.registered_business_name,
    gstRegisteredAddress: row.gst_registered_address,
    businessAddress: row.business_address,
    updatedAt: row.updated_at.toISOString(),
  };
}

/**
 * BR-323: the business columns of `customers` (alias `c`) plus the billing address as one JSON
 * object (camelCase, the `AddressRow` shape) or NULL, for every query that builds a CustomerRow.
 */
const BUSINESS_SELECT = `c.contact_person, c.business_phone, c.business_email, c.registered_business_name,
             c.gst_registered_address, COALESCE(c.updated_at, c.created_at) AS updated_at,
             (SELECT json_build_object('id', ba.id, 'label', ba.label, 'line1', ba.line1, 'line2', ba.line2,
                                       'city', ba.city, 'state', ba.state, 'pincode', ba.pincode,
                                       'isDefault', ba.is_default)
                FROM customer_addresses ba
               WHERE ba.id = c.billing_address_id AND ba.customer_id = c.id AND ba.deleted_at IS NULL) AS business_address`;

/**
 * BR-323: the SQL mirror of `gstRecord()` (gstRecord.ts) over the `classified` CTE columns: TRUE for
 * a B2B/HORECA customer missing the business name, the business type, a format-valid GSTIN or a
 * billing address with line 1, city, state and a 6-digit pincode. Change both together.
 */
const GST_INCOMPLETE_SQL = `(customer_type IN ('B2B', 'HORECA') AND (
      business_name IS NULL OR btrim(business_name) = ''
      OR business_type IS NULL OR btrim(business_type) = ''
      OR gstin IS NULL OR gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$'
      OR business_address IS NULL
      OR btrim(business_address->>'line1') = ''
      OR btrim(business_address->>'city') = ''
      OR btrim(COALESCE(business_address->>'state', '')) = ''
      OR (business_address->>'pincode') !~ '^[1-9][0-9]{5}$'
    ))`;

/**
 * The visible customers with their derived activity. Order and top-up aggregates are confined to
 * the actor's warehouses for `own` (BR-91g), so an Ooty admin's "active" means active at Ooty.
 * "Active" = a completed order or a successful top-up within the window; "new" = created within
 * it (BR-98). `extraWhere` is ANDed onto the customer filter.
 */
function classifiedCte(access: CustomerAccess, windowDays: number, add: Add, extraWhere: string[]): string {
  const visibility = customerVisibility(access, 'c', add);
  const ordersWh = warehouseConfinement(access, 'o.warehouse_id', add);
  const topupsWh = warehouseConfinement(access, 't.warehouse_id', add);
  const window = add(windowDays);
  const where = ['c.deleted_at IS NULL', visibility, ...extraWhere].join(' AND ');
  return `
    base AS (
      SELECT c.id, c.user_id, c.customer_code, c.customer_type, c.business_name, c.business_type, c.gstin, c.gst_verified, c.preferred_warehouse_id, c.created_at,
             ${BUSINESS_SELECT},
             u.full_name, u.mobile, u.email,
             agg.total_orders, agg.lifetime_value, agg.last_order_at,
             GREATEST(agg.last_completed_at, tp.last_topup_at) AS last_activity_at
        FROM customers c
        JOIN users u ON u.id = c.user_id
        CROSS JOIN LATERAL (
          SELECT count(*) FILTER (WHERE o.status <> 'CANCELLED')::int AS total_orders,
                 COALESCE(sum(o.total_amount) FILTER (
                   WHERE o.payment_status = 'PAID' AND o.status NOT IN ('CANCELLED', 'RETURNED')), 0)::numeric(14,2)::text AS lifetime_value,
                 max(o.placed_at) AS last_order_at,
                 max(o.completed_at) AS last_completed_at
            FROM orders o
           WHERE o.customer_id = c.id AND ${ordersWh}
        ) agg
        CROSS JOIN LATERAL (
          SELECT max(t.created_at) AS last_topup_at
            FROM topups t
           WHERE t.status = 'SUCCESS'
             AND (t.customer_id = c.id OR t.wallet_id IN (SELECT w.id FROM wallets w WHERE w.customer_id = c.id))
             AND ${topupsWh}
        ) tp
       WHERE ${where}
    ),
    classified AS (
      SELECT base.*,
             (base.last_activity_at IS NOT NULL
               AND base.last_activity_at >= now() - make_interval(days => ${window}::int)) AS is_active,
             (base.created_at >= now() - make_interval(days => ${window}::int)) AS is_new
        FROM base
    )`;
}

/**
 * BR-115 sort keys: the ORDER BY expression over `classified`, the cast its cursor value takes, and
 * how the row prints that value for the cursor. `lifetime_value` is text in the CTE, so it is
 * compared as numeric (as text "999.99" < "50.00"). Every key is NOT NULL, so a row-value
 * comparison with the id is a total order.
 */
const SORT_SQL: Record<string, { expr: string; cast: string; cursor: string }> = {
  name: { expr: 'full_name', cast: 'text', cursor: 'full_name' },
  createdAt: { expr: 'created_at', cast: 'timestamptz', cursor: microTs('created_at') },
  lifetimeValue: { expr: 'lifetime_value::numeric', cast: 'numeric', cursor: 'lifetime_value' },
  totalOrders: { expr: 'total_orders', cast: 'int', cursor: 'total_orders::text' },
};

/**
 * BR-115: the customer has at least ONE purchase line (an order that is neither PENDING_PAYMENT nor
 * CANCELLED, the `/purchases` definition) matching every filter given, on the same line, at the
 * actor's warehouses for `own` (BR-91g). Null when no purchase filter is set.
 */
function purchaseFilter(args: ListCustomersArgs, alias: string, add: Add): string | null {
  if (args.crop === undefined && args.grade === undefined && args.from === undefined && args.to === undefined) return null;
  const clauses = [
    `fo.customer_id = ${alias}.id`,
    `fo.status NOT IN ('PENDING_PAYMENT', 'CANCELLED')`,
    warehouseConfinement(args.access, 'fo.warehouse_id', add),
  ];
  if (args.crop !== undefined) clauses.push(`fi.crop_id = ${add(args.crop)}::uuid`);
  if (args.grade !== undefined) clauses.push(`fi.grade::text = ${add(args.grade)}::text`);
  if (args.from !== undefined) clauses.push(`(fo.placed_at AT TIME ZONE 'Asia/Kolkata')::date >= ${add(args.from)}::date`);
  if (args.to !== undefined) clauses.push(`(fo.placed_at AT TIME ZONE 'Asia/Kolkata')::date <= ${add(args.to)}::date`);
  return `EXISTS (SELECT 1 FROM orders fo JOIN order_items fi ON fi.order_id = fo.id WHERE ${clauses.join(' AND ')})`;
}

const CUSTOMER_COLUMNS = `id, user_id, customer_code, customer_type, business_name, business_type, gstin, gst_verified, preferred_warehouse_id, full_name, mobile,
  email, total_orders, lifetime_value, last_order_at, last_activity_at, is_active, is_new, created_at,
  contact_person, business_phone, business_email, registered_business_name, gst_registered_address, business_address, updated_at`;

// ---------------------------------------------------------------------------
// Implementation
// ---------------------------------------------------------------------------
export const customersRepo: CustomersRepo = {
  async readActiveWindowDays(db) {
    const res = await db.query<{ value: unknown }>(
      `SELECT value FROM system_config WHERE key = 'active_customer_window_days' LIMIT 1`,
    );
    const value = res.rows[0]?.value;
    const parsed =
      typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
    return Number.isInteger(parsed) && parsed >= 0 ? parsed : null;
  },

  async listCustomers(db, args) {
    const p = params();
    const extra: string[] = [];
    if (args.q !== undefined) {
      const like = p.add(`%${likeEscape(args.q)}%`);
      const clauses = [`u.full_name ILIKE ${like} ESCAPE '\\'`, `c.customer_code ILIKE ${like} ESCAPE '\\'`];
      // Mobile search only for unmasked (scope `all`) actors: otherwise an `own` actor could
      // recover a full number digit by digit through the filter (openapi `q`, BR-92).
      const digits = args.q.replace(/\D/g, '');
      if (!args.access.masked && digits.length >= 3) {
        clauses.push(`regexp_replace(u.mobile, '\\D', '', 'g') LIKE ${p.add(`%${digits}%`)}`);
      }
      extra.push(`(${clauses.join(' OR ')})`);
    }
    const purchase = purchaseFilter(args, 'c', p.add);
    if (purchase !== null) extra.push(purchase);
    const cte = classifiedCte(args.access, args.windowDays, p.add, extra);
    const sort = args.sort ?? 'name';
    const descending = sort.startsWith('-');
    const key = SORT_SQL[sort.replace(/^-/, '')]!;
    const outer: string[] = [];
    if (args.status === 'ACTIVE') outer.push('is_active');
    if (args.status === 'INACTIVE') outer.push('NOT is_active');
    if (args.status === 'NEW') outer.push('is_new');
    if (args.segment === 'INDIVIDUAL') outer.push(`customer_type = 'RETAIL'`);
    if (args.segment === 'BUSINESS') outer.push(`customer_type IN ('B2B', 'HORECA')`);
    if (args.gstRecord === 'INCOMPLETE') outer.push(GST_INCOMPLETE_SQL);
    if (args.gstRecord === 'RECORDED') outer.push(`customer_type IN ('B2B', 'HORECA') AND NOT ${GST_INCOMPLETE_SQL}`);
    if (sort === 'name' && args.after !== undefined) {
      outer.push(`(full_name, id) > (${p.add(args.after.name)}::text, ${p.add(args.after.id)}::uuid)`);
    } else if (args.afterSort !== undefined && args.afterSort.sort === sort) {
      // The id breaks ties in the same direction, so (value, id) is a total order for the keyset.
      outer.push(
        `(${key.expr}, id) ${descending ? '<' : '>'} (${p.add(args.afterSort.value)}::${key.cast}, ${p.add(args.afterSort.id)}::uuid)`,
      );
    }
    // BR-115 counts: one statement, a scalar subquery per page row (never a query per row from
    // the service). Issues are confined to the actor's warehouses through the order, exactly as
    // `listIssues`; tickets are counted by customer, exactly as `listTickets` reads them.
    const issueWh = warehouseConfinement(args.access, 'io.warehouse_id', p.add);
    const limit = p.add(args.limit + 1);
    const direction = descending ? 'DESC' : 'ASC';
    const res = await db.query<CustomerDbRow & { issue_count: number; ticket_count: number; sort_cursor: string }>(
      `WITH ${cte}
       SELECT ${CUSTOMER_COLUMNS},
              (SELECT count(*)::int FROM return_requests ir JOIN orders io ON io.id = ir.order_id
                WHERE ir.customer_id = classified.id AND ${issueWh}) AS issue_count,
              (SELECT count(*)::int FROM support_tickets it WHERE it.customer_id = classified.id) AS ticket_count,
              ${key.cursor} AS sort_cursor
         FROM classified
        WHERE ${outer.length === 0 ? 'TRUE' : outer.join(' AND ')}
        ORDER BY ${key.expr} ${direction}, id ${direction}
        LIMIT ${limit}`,
      p.values,
    );
    return fetched(
      res.rows.map((row) => ({
        ...toCustomer(row),
        issueCount: row.issue_count,
        ticketCount: row.ticket_count,
        sortCursor: row.sort_cursor,
      })),
      args.limit,
    );
  },

  async summarize(db, access, windowDays) {
    const p = params();
    const cte = classifiedCte(access, windowDays, p.add, []);
    const res = await db.query<Omit<CustomerSummaryCounts, 'businessIncomplete'> & { business_incomplete: number }>(
      `WITH ${cte}
       SELECT count(*)::int AS total,
              count(*) FILTER (WHERE is_active)::int AS active,
              count(*) FILTER (WHERE is_new)::int AS new,
              count(*) FILTER (WHERE customer_type = 'RETAIL')::int AS retail,
              count(*) FILTER (WHERE customer_type = 'B2B')::int AS b2b,
              count(*) FILTER (WHERE customer_type = 'HORECA')::int AS horeca,
              count(*) FILTER (WHERE ${GST_INCOMPLETE_SQL})::int AS business_incomplete
         FROM classified`,
      p.values,
    );
    const row = res.rows[0];
    return {
      total: row?.total ?? 0,
      active: row?.active ?? 0,
      new: row?.new ?? 0,
      retail: row?.retail ?? 0,
      b2b: row?.b2b ?? 0,
      horeca: row?.horeca ?? 0,
      businessIncomplete: row?.business_incomplete ?? 0,
    };
  },

  async dashboard(db, access, period) {
    const p = params();
    const visibility = customerVisibility(access, 'c', p.add);
    const ordersWh = warehouseConfinement(access, 'o.warehouse_id', p.add);

    let boundsSql: string;
    let bucketsSql: string;
    switch (period) {
      case 'thisWeek':
        boundsSql = `
          SELECT date_trunc('week', today::timestamp)::date AS start_date,
                 (date_trunc('week', today::timestamp)::date + 6) AS end_date,
                 false AS all_time
            FROM now_ist`;
        bucketsSql = `
          SELECT gs::date AS b_start,
                 gs::date AS b_end,
                 to_char(gs, 'Dy DD') AS label
            FROM bounds,
                 generate_series(bounds.start_date, bounds.end_date, interval '1 day') AS gs`;
        break;
      case 'lastWeek':
        boundsSql = `
          SELECT (date_trunc('week', today::timestamp)::date - 7) AS start_date,
                 (date_trunc('week', today::timestamp)::date - 1) AS end_date,
                 false AS all_time
            FROM now_ist`;
        bucketsSql = `
          SELECT gs::date AS b_start,
                 gs::date AS b_end,
                 to_char(gs, 'Dy DD') AS label
            FROM bounds,
                 generate_series(bounds.start_date, bounds.end_date, interval '1 day') AS gs`;
        break;
      case 'thisMonth':
        boundsSql = `
          SELECT date_trunc('month', today::timestamp)::date AS start_date,
                 (date_trunc('month', today::timestamp) + interval '1 month' - interval '1 day')::date AS end_date,
                 false AS all_time
            FROM now_ist`;
        bucketsSql = `
          SELECT (bounds.start_date + gs * 7)::date AS b_start,
                 LEAST((bounds.start_date + gs * 7 + 6)::date, bounds.end_date) AS b_end,
                 to_char(bounds.start_date + gs * 7, 'DD') || '-' ||
                   to_char(LEAST((bounds.start_date + gs * 7 + 6)::date, bounds.end_date), 'DD Mon') AS label
            FROM bounds,
                 generate_series(0, 4) AS gs
           WHERE bounds.start_date + gs * 7 <= bounds.end_date`;
        break;
      case 'last30Days':
        boundsSql = `
          SELECT (today - 29)::date AS start_date,
                 today::date AS end_date,
                 false AS all_time
            FROM now_ist`;
        bucketsSql = `
          SELECT (bounds.start_date + gs * 6)::date AS b_start,
                 (bounds.start_date + gs * 6 + 5)::date AS b_end,
                 CASE
                   WHEN date_trunc('month', bounds.start_date + gs * 6) = date_trunc('month', bounds.start_date + gs * 6 + 5)
                     THEN to_char(bounds.start_date + gs * 6, 'DD') || '-' || to_char(bounds.start_date + gs * 6 + 5, 'DD Mon')
                   ELSE to_char(bounds.start_date + gs * 6, 'DD Mon') || '-' || to_char(bounds.start_date + gs * 6 + 5, 'DD Mon')
                 END AS label
            FROM bounds,
                 generate_series(0, 4) AS gs`;
        break;
      case 'allTime':
        boundsSql = `
          SELECT NULL::date AS start_date,
                 today::date AS end_date,
                 true AS all_time
            FROM now_ist`;
        bucketsSql = `
          SELECT (date_trunc('month', now_ist.today::timestamp) - (gs * interval '1 month'))::date AS b_start,
                 (date_trunc('month', now_ist.today::timestamp) - ((gs - 1) * interval '1 month') - interval '1 day')::date AS b_end,
                 to_char(date_trunc('month', now_ist.today::timestamp) - (gs * interval '1 month'), 'Mon YY') AS label
            FROM now_ist,
                 generate_series(5, 0, -1) AS gs`;
        break;
    }

    const totalsRes = await db.query<{
      total: number;
      individual: number;
      business: number;
      details_pending: number;
      new_registrations: number;
      recent_orders: number;
    }>(
      `WITH now_ist AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
            bounds AS (${boundsSql}),
            visible_customers AS (
              SELECT c.id, c.customer_type, c.business_name, c.gstin, c.gst_verified, c.created_at
                FROM customers c
               WHERE c.deleted_at IS NULL AND ${visibility}
            ),
            cust_counts AS (
              SELECT count(*)::int AS total,
                     count(*) FILTER (WHERE customer_type = 'RETAIL')::int AS individual,
                     count(*) FILTER (WHERE customer_type IN ('B2B', 'HORECA'))::int AS business,
                     count(*) FILTER (
                       WHERE customer_type IN ('B2B', 'HORECA')
                         AND (business_name IS NULL OR btrim(business_name) = '' OR gstin IS NULL OR btrim(gstin) = '' OR NOT gst_verified)
                     )::int AS details_pending,
                     count(*) FILTER (
                       WHERE bounds.all_time
                          OR (created_at >= (bounds.start_date::timestamp AT TIME ZONE 'Asia/Kolkata')
                              AND created_at < ((bounds.end_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
                     )::int AS new_registrations
                FROM visible_customers
                CROSS JOIN bounds
            ),
            ord_counts AS (
              SELECT count(*)::int AS recent_orders
                FROM orders o
                JOIN visible_customers vc ON vc.id = o.customer_id
                CROSS JOIN bounds
               WHERE ${ordersWh}
                 AND o.status <> 'CANCELLED'
                 AND (
                   bounds.all_time
                   OR (o.placed_at >= (bounds.start_date::timestamp AT TIME ZONE 'Asia/Kolkata')
                       AND o.placed_at < ((bounds.end_date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
                 )
            )
       SELECT cust_counts.*, ord_counts.recent_orders FROM cust_counts CROSS JOIN ord_counts`,
      p.values,
    );

    const trendP = params();
    const trendVisibility = customerVisibility(access, 'c', trendP.add);
    const trendRes = await db.query<{
      label: string;
      start_date: string;
      end_date: string;
      count: number;
    }>(
      `WITH now_ist AS (SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date AS today),
            bounds AS (${boundsSql}),
            buckets AS (${bucketsSql}),
            visible_customers AS (
              SELECT c.created_at
                FROM customers c
               WHERE c.deleted_at IS NULL AND ${trendVisibility}
            )
       SELECT b.label,
              to_char(b.b_start, 'YYYY-MM-DD') AS start_date,
              to_char(b.b_end, 'YYYY-MM-DD') AS end_date,
              count(vc.created_at)::int AS count
         FROM buckets b
         LEFT JOIN visible_customers vc
           ON vc.created_at >= (b.b_start::timestamp AT TIME ZONE 'Asia/Kolkata')
          AND vc.created_at < ((b.b_end + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')
        GROUP BY b.b_start, b.b_end, b.label
        ORDER BY b.b_start ASC`,
      trendP.values,
    );

    const row = totalsRes.rows[0];
    return {
      total: row?.total ?? 0,
      individual: row?.individual ?? 0,
      business: row?.business ?? 0,
      detailsPending: row?.details_pending ?? 0,
      newRegistrations: row?.new_registrations ?? 0,
      recentOrders: row?.recent_orders ?? 0,
      registrationsTrend: trendRes.rows.map((r) => ({
        label: r.label,
        startDate: r.start_date,
        endDate: r.end_date,
        count: r.count,
      })),
    };
  },

  async findCustomer(db, customerId, access, windowDays) {
    const p = params();
    const cte = classifiedCte(access, windowDays, p.add, [`c.id = ${p.add(customerId)}::uuid`]);
    const res = await db.query<CustomerDbRow>(`WITH ${cte} SELECT ${CUSTOMER_COLUMNS} FROM classified LIMIT 1`, p.values);
    const row = res.rows[0];
    return row === undefined ? null : toCustomer(row);
  },

  async isVisible(db, customerId, access) {
    const p = params();
    const id = p.add(customerId);
    const res = await db.query(
      `SELECT 1 FROM customers c WHERE c.id = ${id}::uuid AND c.deleted_at IS NULL AND ${customerVisibility(access, 'c', p.add)} LIMIT 1`,
      p.values,
    );
    return (res.rowCount ?? 0) > 0;
  },

  async listAddresses(db, customerId) {
    const res = await db.query<{
      id: string;
      label: string | null;
      line1: string;
      line2: string | null;
      city: string;
      state: string | null;
      pincode: string;
      is_default: boolean;
    }>(
      `SELECT id, label, line1, line2, city, state, pincode, is_default
         FROM customer_addresses
        WHERE customer_id = $1 AND deleted_at IS NULL
        ORDER BY is_default DESC, created_at, id`,
      [customerId],
    );
    return res.rows.map((r) => ({
      id: r.id,
      label: r.label,
      line1: r.line1,
      line2: r.line2,
      city: r.city,
      state: r.state,
      pincode: r.pincode,
      isDefault: r.is_default,
    }));
  },

  async listPurchases(db, customerId, args) {
    const p = params();
    const customer = p.add(customerId);
    const wh = warehouseConfinement(args.access, 'o.warehouse_id', p.add);
    const after = timeKeyCondition(args.after, 'o.placed_at', 'oi.id', p.add);
    const limit = p.add(args.limit + 1);
    // An order that was never paid for (PENDING_PAYMENT) or was cancelled is not a purchase.
    // Only crop-level columns are read: no batch, farmer or farm column is selected (BR-90).
    const res = await db.query<{
      order_id: string;
      order_number: string;
      channel: string;
      warehouse_id: string;
      item_id: string;
      crop_id: string;
      crop_name: string;
      grade: string;
      qty_kg: string;
      unit_price: string;
      line_total: string;
      placed_at: Date;
      cursor_ts: string;
    }>(
      `SELECT o.id AS order_id, o.order_number, o.channel, o.warehouse_id, oi.id AS item_id,
              oi.crop_id, cm.name AS crop_name, oi.grade::text AS grade, oi.qty_kg::text AS qty_kg,
              oi.unit_price::text AS unit_price, oi.line_total::text AS line_total, o.placed_at,
              ${microTs('o.placed_at')} AS cursor_ts
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         JOIN crop_master cm ON cm.id = oi.crop_id
        WHERE o.customer_id = ${customer}::uuid
          AND o.status NOT IN ('PENDING_PAYMENT', 'CANCELLED')
          AND ${wh} AND ${after}
        ORDER BY o.placed_at DESC, oi.id DESC
        LIMIT ${limit}`,
      p.values,
    );
    return fetched(
      res.rows.map((r) => ({
        orderId: r.order_id,
        orderNumber: r.order_number,
        channel: r.channel,
        warehouseId: r.warehouse_id,
        itemId: r.item_id,
        productId: r.crop_id,
        productName: r.crop_name,
        grade: r.grade,
        qtyKg: r.qty_kg,
        unitPrice: r.unit_price,
        lineTotal: r.line_total,
        purchasedAt: r.placed_at.toISOString(),
        cursorTs: r.cursor_ts,
      })),
      args.limit,
    );
  },

  async listOrders(db, customerId, args) {
    const p = params();
    const customer = p.add(customerId);
    const wh = warehouseConfinement(args.access, 'o.warehouse_id', p.add);
    const after = timeKeyCondition(args.after, 'o.placed_at', 'o.id', p.add);
    const limit = p.add(args.limit + 1);
    const res = await db.query<{
      id: string;
      order_number: string;
      channel: string;
      status: string;
      payment_status: string;
      payment_method: string | null;
      warehouse_id: string;
      item_count: number;
      total_amount: string;
      invoice_number: string | null;
      placed_at: Date;
      completed_at: Date | null;
      cursor_ts: string;
    }>(
      `SELECT o.id, o.order_number, o.channel, o.status::text AS status, o.payment_status,
              o.payment_method::text AS payment_method, o.warehouse_id,
              (SELECT count(*) FROM order_items oi WHERE oi.order_id = o.id)::int AS item_count,
              o.total_amount::text AS total_amount,
              (SELECT i.invoice_number FROM invoices i
                WHERE i.order_id = o.id AND i.invoice_type IN ('SALE_RETAIL', 'SALE_B2B') AND i.status <> 'CANCELLED'
                ORDER BY i.created_at DESC LIMIT 1) AS invoice_number,
              o.placed_at, o.completed_at, ${microTs('o.placed_at')} AS cursor_ts
         FROM orders o
        WHERE o.customer_id = ${customer}::uuid AND ${wh} AND ${after}
        ORDER BY o.placed_at DESC, o.id DESC
        LIMIT ${limit}`,
      p.values,
    );
    return fetched(
      res.rows.map((r) => ({
        id: r.id,
        orderNumber: r.order_number,
        channel: r.channel,
        status: r.status,
        paymentStatus: r.payment_status,
        paymentMethod: r.payment_method,
        warehouseId: r.warehouse_id,
        itemCount: r.item_count,
        totalAmount: r.total_amount,
        invoiceNumber: r.invoice_number,
        placedAt: r.placed_at.toISOString(),
        completedAt: iso(r.completed_at),
        cursorTs: r.cursor_ts,
      })),
      args.limit,
    );
  },

  async findWallet(db, customerId) {
    // The balance is summed from the ledger itself, not read from the trigger-maintained cache,
    // so the read-only view reports exactly what the ledger says (BR-93e).
    const res = await db.query<{
      id: string;
      status: string;
      currency: string;
      ledger_balance: string;
      credited_paise: string;
      used_paise: string;
      txn_count: number;
      last_at: Date | null;
    }>(
      // BR-129: both totals are aggregates over the same append-only ledger rows as the balance, each
      // row converted to integer paise before it is summed (numeric(12,2) * 100 is exact).
      `SELECT w.id, w.status, w.currency, l.ledger_balance, l.credited_paise, l.used_paise, l.txn_count, l.last_at
         FROM wallets w
         CROSS JOIN LATERAL (
           SELECT COALESCE(sum(CASE WHEN t.direction = 'CREDIT' THEN t.amount ELSE -t.amount END), 0)::numeric(14,2)::text AS ledger_balance,
                  COALESCE(sum((t.amount * 100)::bigint) FILTER (WHERE t.direction = 'CREDIT'), 0)::text AS credited_paise,
                  COALESCE(sum((t.amount * 100)::bigint) FILTER (WHERE t.direction = 'DEBIT' AND t.type::text = ANY($2::text[])), 0)::text AS used_paise,
                  count(*)::int AS txn_count,
                  max(t.created_at) AS last_at
             FROM wallet_transactions t
            WHERE t.wallet_id = w.id
         ) l
        WHERE w.customer_id = $1
        LIMIT 1`,
      [customerId, [...WALLET_USAGE_TYPES]],
    );
    const row = res.rows[0];
    if (row === undefined) return null;
    return {
      walletId: row.id,
      status: row.status,
      currency: row.currency,
      ledgerBalance: row.ledger_balance,
      totalCreditedPaise: row.credited_paise,
      totalUsedPaise: row.used_paise,
      transactionCount: row.txn_count,
      lastTransactionAt: iso(row.last_at),
    };
  },

  async listWalletTransactions(db, walletId, after, limit) {
    // Keyset on (created_at, id) DESC: the cursor carries BOTH columns of the ORDER BY. A cursor
    // on `id` alone skips or repeats rows because uuids are not ordered by time.
    const p = params();
    const wallet = p.add(walletId);
    const cond = timeKeyCondition(after, 't.created_at', 't.id', p.add);
    const lim = p.add(limit + 1);
    const res = await db.query<WalletTransactionRow & { cursor_ts: string }>(
      `SELECT t.*, tu.fiscal_cash_tag, tu.warehouse_id, ${microTs('t.created_at')} AS cursor_ts
         FROM wallet_transactions t
         LEFT JOIN topups tu ON tu.wallet_txn_id = t.id
        WHERE t.wallet_id = ${wallet}::uuid AND ${cond}
        ORDER BY t.created_at DESC, t.id DESC
        LIMIT ${lim}`,
      p.values,
    );
    return fetched(
      res.rows.map((r) => ({ txn: toWalletTransactionResponse(r) as AdminWalletTransaction, cursorTs: r.cursor_ts })),
      limit,
    );
  },

  async findWalletTransaction(db, walletId, txnId) {
    const res = await db.query<WalletTransactionRow>(
      `SELECT t.*, tu.fiscal_cash_tag, tu.warehouse_id
         FROM wallet_transactions t
         LEFT JOIN topups tu ON tu.wallet_txn_id = t.id
        WHERE t.id = $1 AND t.wallet_id = $2
        LIMIT 1`,
      [txnId, walletId],
    );
    const row = res.rows[0];
    return row === undefined ? null : (toWalletTransactionResponse(row) as AdminWalletTransaction);
  },

  async listIssues(db, customerId, args) {
    const p = params();
    const customer = p.add(customerId);
    const wh = warehouseConfinement(args.access, 'o.warehouse_id', p.add);
    const after = timeKeyCondition(args.after, 'rr.created_at', 'rr.id', p.add);
    const limit = p.add(args.limit + 1);
    // return_requests has no warehouse column: the warehouse is the order's (0046 comment).
    const res = await db.query<{
      id: string;
      order_id: string | null;
      order_number: string | null;
      status: string;
      reason: string | null;
      refund_amount: string | null;
      created_at: Date;
      resolved_at: Date | null;
      cursor_ts: string;
    }>(
      `SELECT rr.id, rr.order_id, o.order_number, rr.status::text AS status, rr.reason,
              (SELECT round(sum(oi.unit_price * ri.accepted_qty), 2)::text
                 FROM return_request_items ri JOIN order_items oi ON oi.id = ri.order_item_id
                WHERE ri.return_request_id = rr.id AND ri.accepted_qty IS NOT NULL) AS refund_amount,
              rr.created_at,
              (SELECT min(h.created_at) FROM return_request_status_history h
                WHERE h.return_request_id = rr.id AND h.to_status IN ('REJECTED', 'REFUNDED')) AS resolved_at,
              ${microTs('rr.created_at')} AS cursor_ts
         FROM return_requests rr
         JOIN orders o ON o.id = rr.order_id
        WHERE rr.customer_id = ${customer}::uuid AND ${wh} AND ${after}
        ORDER BY rr.created_at DESC, rr.id DESC
        LIMIT ${limit}`,
      p.values,
    );
    return fetched(
      res.rows.map((r) => ({
        id: r.id,
        orderId: r.order_id,
        orderNumber: r.order_number,
        status: r.status,
        reason: r.reason,
        refundAmount: r.refund_amount,
        createdAt: r.created_at.toISOString(),
        resolvedAt: iso(r.resolved_at),
        cursorTs: r.cursor_ts,
      })),
      args.limit,
    );
  },

  async listTickets(db, customerId, after, limit) {
    const p = params();
    const customer = p.add(customerId);
    const cond = timeKeyCondition(after, 'st.created_at', 'st.id', p.add);
    const lim = p.add(limit + 1);
    const res = await db.query<TicketDbRow>(
      `SELECT ${TICKET_COLUMNS}
         FROM support_tickets st
        WHERE st.customer_id = ${customer}::uuid AND ${cond}
        ORDER BY st.created_at DESC, st.id DESC
        LIMIT ${lim}`,
      p.values,
    );
    return fetched(res.rows.map(toTicket), limit);
  },

  async listAllTickets(db, args) {
    const p = params();
    // The inner join drops farmer tickets (customer_id NULL) and binds every row to a live customer
    // the BR-91 predicate is evaluated against, exactly as the per-customer routes' isVisible does.
    const visible = customerVisibility(args.access, 'c', p.add);
    const status = args.status === undefined ? 'TRUE' : `st.status = ${p.add(args.status)}`;
    const assignee =
      args.assignedTo === undefined
        ? 'TRUE'
        : args.assignedTo === null
          ? 'st.assigned_to IS NULL'
          : `st.assigned_to = ${p.add(args.assignedTo)}::uuid`;
    const cond = timeKeyCondition(args.after, 'st.created_at', 'st.id', p.add);
    const lim = p.add(args.limit + 1);
    const res = await db.query<TicketDbRow & { customer_id: string; customer_name: string; customer_code: string }>(
      `SELECT ${TICKET_COLUMNS}, c.id AS customer_id, u.full_name AS customer_name, c.customer_code
         FROM support_tickets st
         JOIN customers c ON c.id = st.customer_id
         JOIN users u ON u.id = c.user_id
        WHERE c.deleted_at IS NULL AND ${visible} AND ${status} AND ${assignee} AND ${cond}
        ORDER BY st.created_at DESC, st.id DESC
        LIMIT ${lim}`,
      p.values,
    );
    return fetched(
      res.rows.map((row) => ({
        ...toTicket(row),
        customerId: row.customer_id,
        customerName: row.customer_name,
        customerCode: row.customer_code,
      })),
      args.limit,
    );
  },

  async findTicket(db, customerId, ticketId, forUpdate = false) {
    const res = await db.query<TicketDbRow>(
      `SELECT ${TICKET_COLUMNS}
         FROM support_tickets st
        WHERE st.id = $1 AND st.customer_id = $2
        LIMIT 1 ${forUpdate ? 'FOR UPDATE' : ''}`,
      [ticketId, customerId],
    );
    const row = res.rows[0];
    return row === undefined ? null : toTicket(row);
  },

  async updateTicketAssignment(db, customerId, ticketId, assignedToUserId) {
    const res = await db.query(
      `UPDATE support_tickets
          SET assigned_to = $3::uuid, updated_at = now()
        WHERE id = $1 AND customer_id = $2`,
      [ticketId, customerId, assignedToUserId],
    );
    return (res.rowCount ?? 0) > 0;
  },

  // The same eligibility lookup as the farmer help-desk assignment (support-tickets.repo.ts): the
  // user must be live and ACTIVE and hold a current (not expired) role that grants the code.
  async userHoldsPermission(db, userId, permissionCode) {
    const res = await db.query<{ ok: boolean }>(
      `SELECT EXISTS (
         SELECT 1
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN role_permissions rp ON rp.role_id = ur.role_id
           JOIN permissions p ON p.id = rp.permission_id
          WHERE u.id = $1
            AND u.status = 'ACTIVE'
            AND u.deleted_at IS NULL
            AND (ur.valid_to IS NULL OR ur.valid_to > now())
            AND p.code = $2
            AND rp.scope <> 'none'
       ) AS ok`,
      [userId, permissionCode],
    );
    return res.rows[0]?.ok === true;
  },

  async listMessages(db, ticketIds) {
    if (ticketIds.length === 0) return [];
    // senderRole: the ticket's customer is CUSTOMER; anyone else is their highest active role,
    // falling back to the user type. support_messages has no sender_role column of its own.
    const res = await db.query<{
      id: string;
      ticket_id: string;
      sender_user_id: string | null;
      sender_role: string;
      body: string;
      is_internal: boolean;
      attachment_key: string | null;
      created_at: Date;
    }>(
      `SELECT m.id, m.ticket_id, m.sender_user_id,
              CASE WHEN m.sender_user_id = cu.user_id THEN 'CUSTOMER'
                   ELSE COALESCE(
                     (SELECT ur.role_code FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                       WHERE ur.user_id = m.sender_user_id AND (ur.valid_to IS NULL OR ur.valid_to > now())
                       ORDER BY r.hierarchy_level, ur.role_code LIMIT 1),
                     su.user_type::text)
              END AS sender_role,
              m.body, m.is_internal, m.attachment_key, m.created_at
         FROM support_messages m
         JOIN support_tickets st ON st.id = m.ticket_id
         LEFT JOIN customers cu ON cu.id = st.customer_id
         LEFT JOIN users su ON su.id = m.sender_user_id
        WHERE m.ticket_id = ANY($1::uuid[])
        ORDER BY m.created_at, m.id`,
      [ticketIds],
    );
    return res.rows.map((r) => ({
      id: r.id,
      ticketId: r.ticket_id,
      senderUserId: r.sender_user_id,
      senderRole: r.sender_role,
      body: r.body,
      isInternal: r.is_internal,
      attachmentKey: r.attachment_key,
      createdAt: r.created_at.toISOString(),
    }));
  },

  async farmerIdentityTerms(db, customerId, orderIds) {
    const res = await db.query<{ term: string | null; kind: 'term' | 'person' | 'phone' }>(
      `WITH lines AS (
         SELECT oi.batch_id
           FROM order_items oi JOIN orders o ON o.id = oi.order_id
          WHERE (o.customer_id = $1 OR o.id = ANY($2::uuid[])) AND oi.batch_id IS NOT NULL
       ),
       f AS (
         SELECT DISTINCT b.source_farmer_id AS farmer_id
           FROM inventory_batches b JOIN lines l ON l.batch_id = b.id
       )
       SELECT fr.id::text AS term, 'term' AS kind FROM farmers fr JOIN f ON f.farmer_id = fr.id
       UNION SELECT fr.tohfa_farmer_id, 'term' FROM farmers fr JOIN f ON f.farmer_id = fr.id
       UNION SELECT fr.village, 'term' FROM farmers fr JOIN f ON f.farmer_id = fr.id
       UNION SELECT u.full_name, 'person' FROM farmers fr JOIN f ON f.farmer_id = fr.id JOIN users u ON u.id = fr.user_id
       UNION SELECT u.mobile, 'phone' FROM farmers fr JOIN f ON f.farmer_id = fr.id JOIN users u ON u.id = fr.user_id
       UNION SELECT fm.name, 'term' FROM farms fm JOIN f ON f.farmer_id = fm.farmer_id
       UNION SELECT fm.village, 'term' FROM farms fm JOIN f ON f.farmer_id = fm.farmer_id
       UNION SELECT fm.survey_number, 'term' FROM farms fm JOIN f ON f.farmer_id = fm.farmer_id
       UNION SELECT fm.centroid_lat::text, 'term' FROM farms fm JOIN f ON f.farmer_id = fm.farmer_id
       UNION SELECT fm.centroid_lng::text, 'term' FROM farms fm JOIN f ON f.farmer_id = fm.farmer_id
       UNION SELECT b.batch_code, 'term' FROM inventory_batches b JOIN lines l ON l.batch_id = b.id`,
      [customerId, orderIds],
    );
    const terms: string[] = [];
    const personNames: string[] = [];
    const phones: string[] = [];
    for (const row of res.rows) {
      if (row.term === null) continue;
      if (row.kind === 'person') personNames.push(row.term);
      else if (row.kind === 'phone') phones.push(row.term);
      else terms.push(row.term);
    }
    return { terms, personNames, phones };
  },

  async customerContact(db, customerId) {
    const res = await db.query<{ mobile: string; email: string | null }>(
      `SELECT u.mobile, u.email FROM customers c JOIN users u ON u.id = c.user_id WHERE c.id = $1`,
      [customerId],
    );
    return res.rows[0] ?? null;
  },

  async insertMessage(db, input) {
    const res = await db.query<{ id: string; created_at: Date }>(
      `INSERT INTO support_messages (ticket_id, sender_user_id, body, attachment_key, is_internal)
       VALUES ($1, $2, $3, $4, false)
       RETURNING id, created_at`,
      [input.ticketId, input.senderUserId, input.body, input.attachmentKey],
    );
    const row = res.rows[0];
    if (row === undefined) throw new Error('support_messages insert returned no row');
    return { id: row.id, createdAt: row.created_at.toISOString() };
  },

  async findLiveUserByMobile(db, mobile) {
    const res = await db.query<{ id: string; user_type: string; status: string; full_name: string }>(
      `SELECT id, user_type, status, full_name FROM users WHERE mobile = $1 AND deleted_at IS NULL LIMIT 1`,
      [mobile],
    );
    const row = res.rows[0];
    return row ? { id: row.id, userType: row.user_type, status: row.status, fullName: row.full_name } : null;
  },

  async findLiveUserByEmail(db, email) {
    // Same predicate as uq_users_email_live (db/migrations/0002): lower(email), live rows only, so
    // this check and the index agree on what "taken" means.
    const res = await db.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(email) = lower($1) AND email IS NOT NULL AND deleted_at IS NULL LIMIT 1`,
      [email],
    );
    const row = res.rows[0];
    return row ? { id: row.id } : null;
  },

  async findLiveCustomerByUserId(db, userId) {
    const res = await db.query<{ id: string }>(
      `SELECT id FROM customers WHERE user_id = $1 AND deleted_at IS NULL LIMIT 1`,
      [userId],
    );
    return res.rows[0]?.id ?? null;
  },

  async findLiveRolesByUserId(db, userId) {
    const res = await db.query<{ code: string }>(
      `SELECT r.code
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = $1 AND (ur.valid_to IS NULL OR ur.valid_to > now())`,
      [userId],
    );
    return res.rows.map((r) => r.code);
  },

  async hasLiveFarmer(db, userId) {
    const res = await db.query<{ count: string }>(
      `SELECT count(*) AS count FROM farmers WHERE user_id = $1 AND deleted_at IS NULL`,
      [userId],
    );
    return Number(res.rows[0]?.count ?? 0) > 0;
  },

  async insertUser(db, data) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO users (mobile, full_name, email, user_type, status)
       VALUES ($1, $2, $3, 'CUSTOMER', 'ACTIVE')
       RETURNING id`,
      [data.mobile, data.fullName, data.email ?? null],
    );
    return res.rows[0]!.id;
  },

  async assignCustomerRole(db, userId) {
    await db.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, (SELECT id FROM roles WHERE code = 'CUSTOMER'))
       ON CONFLICT DO NOTHING`,
      [userId],
    );
  },

  async generateCustomerCode(db) {
    await db.query(`SELECT pg_advisory_xact_lock(hashtextextended('customers.customer_code', 0))`);
    const maxRes = await db.query<{ max_seq: string }>(
      `SELECT COALESCE(MAX(substring(customer_code FROM '^CUST-([0-9]+)$')::bigint), 0)::text AS max_seq FROM customers`,
    );
    const seqRes = await db.query<{ val: string }>(`SELECT nextval('customer_code_seq')::text AS val`);
    const nextNum = Math.max(Number(maxRes.rows[0]?.max_seq ?? 0) + 1, Number(seqRes.rows[0]?.val ?? 1));
    return `CUST-${String(nextNum).padStart(4, '0')}`;
  },

  async insertCustomer(db, data) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO customers (
         user_id, customer_code, customer_type, business_name, business_type,
         gstin, gst_verified, preferred_warehouse_id
       ) VALUES ($1, $2, $3, $4, $5, $6, false, $7)
       RETURNING id`,
      [
        data.userId,
        data.customerCode,
        data.customerType,
        data.businessName ?? null,
        data.businessType ?? null,
        data.gstin ?? null,
        data.preferredWarehouseId ?? null,
      ],
    );
    return res.rows[0]!.id;
  },

  async insertCustomerAddress(db, data) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO customer_addresses (
         customer_id, label, line1, line2, city, district, state, pincode, is_default
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        data.customerId,
        data.label ?? (data.isDefault ? 'HOME' : null),
        data.line1,
        data.line2 ?? null,
        data.city,
        data.district ?? null,
        data.state ?? 'Tamil Nadu',
        data.pincode,
        data.isDefault ?? false,
      ],
    );
    return res.rows[0]!.id;
  },

  async setDefaultAddress(db, customerId, addressId) {
    await db.query(`UPDATE customers SET default_address_id = $2 WHERE id = $1`, [customerId, addressId]);
  },

  async createWallet(db, customerId) {
    const res = await db.query<{ id: string }>(
      `INSERT INTO wallets (owner_type, customer_id, balance, currency, status)
       VALUES ('CUSTOMER', $1, 0, 'INR', 'ACTIVE')
       ON CONFLICT (customer_id) WHERE customer_id IS NOT NULL DO UPDATE SET status = 'ACTIVE'
       RETURNING id`,
      [customerId],
    );
    return res.rows[0]!.id;
  },

  async findCustomerGstinConflict(db, gstin, excludeCustomerId) {
    const res = await db.query(
      `SELECT 1 FROM customers WHERE gstin = $1 AND ($2::uuid IS NULL OR id <> $2::uuid) AND deleted_at IS NULL LIMIT 1`,
      [gstin, excludeCustomerId ?? null],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async checkWarehouseActive(db, warehouseId) {
    const res = await db.query(
      `SELECT 1 FROM warehouses WHERE id = $1 AND is_active = true AND deleted_at IS NULL LIMIT 1`,
      [warehouseId],
    );
    return (res.rowCount ?? 0) > 0;
  },

  async getCustomerById(db, customerId) {
    const res = await db.query<CustomerDbRow>(
      `SELECT c.id, c.user_id, c.customer_code, c.customer_type, c.business_name, c.business_type,
              c.gstin, c.gst_verified, c.preferred_warehouse_id, c.created_at,
              ${BUSINESS_SELECT},
              u.full_name, u.mobile, u.email,
              c.total_orders, c.lifetime_value::text AS lifetime_value,
              NULL::timestamptz AS last_order_at, NULL::timestamptz AS last_activity_at,
              true AS is_active, false AS is_new
         FROM customers c
         JOIN users u ON u.id = c.user_id
        WHERE c.id = $1 AND c.deleted_at IS NULL
        LIMIT 1`,
      [customerId],
    );
    const row = res.rows[0];
    return row ? toCustomer(row) : null;
  },

  async updateCustomer(db, customerId, data) {
    const setClauses: string[] = ['updated_at = now()'];
    const p = params();
    const idParam = p.add(customerId);
    if (data.customerType !== undefined) setClauses.push(`customer_type = ${p.add(data.customerType)}`);
    if (data.businessName !== undefined) setClauses.push(`business_name = ${p.add(data.businessName)}`);
    if (data.businessType !== undefined) setClauses.push(`business_type = ${p.add(data.businessType)}`);
    if (data.gstin !== undefined) setClauses.push(`gstin = ${p.add(data.gstin)}`);
    if (data.gstVerified !== undefined) setClauses.push(`gst_verified = ${p.add(data.gstVerified)}`);
    if (data.preferredWarehouseId !== undefined) setClauses.push(`preferred_warehouse_id = ${p.add(data.preferredWarehouseId)}`);
    if (data.contactPerson !== undefined) setClauses.push(`contact_person = ${p.add(data.contactPerson)}`);
    if (data.businessPhone !== undefined) setClauses.push(`business_phone = ${p.add(data.businessPhone)}`);
    if (data.businessEmail !== undefined) setClauses.push(`business_email = ${p.add(data.businessEmail)}`);
    if (data.registeredBusinessName !== undefined) setClauses.push(`registered_business_name = ${p.add(data.registeredBusinessName)}`);
    if (data.gstRegisteredAddress !== undefined) setClauses.push(`gst_registered_address = ${p.add(data.gstRegisteredAddress)}`);
    if (data.billingAddressId !== undefined) setClauses.push(`billing_address_id = ${p.add(data.billingAddressId)}::uuid`);
    await db.query(`UPDATE customers SET ${setClauses.join(', ')} WHERE id = ${idParam}::uuid`, p.values);
  },

  async countIssuedInvoices(db, customerId) {
    const res = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n
         FROM invoices
        WHERE customer_id = $1
          AND status IN ('ISSUED', 'CREDIT_NOTED')
          AND invoice_type::text <> 'CREDIT_NOTE'`,
      [customerId],
    );
    return res.rows[0]?.n ?? 0;
  },

  async retireBillingAddress(db, customerId, addressId) {
    await db.query(
      `UPDATE customer_addresses a
          SET deleted_at = now(), updated_at = now()
        WHERE a.id = $2 AND a.customer_id = $1 AND a.deleted_at IS NULL AND NOT a.is_default
          AND NOT EXISTS (SELECT 1 FROM customers dc WHERE dc.default_address_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.delivery_address_id = a.id)`,
      [customerId, addressId],
    );
  },

  async updateUser(db, userId, data) {
    const setClauses: string[] = ['updated_at = now()'];
    const p = params();
    const idParam = p.add(userId);
    if (data.fullName !== undefined) setClauses.push(`full_name = ${p.add(data.fullName)}`);
    if (data.email !== undefined) setClauses.push(`email = ${p.add(data.email)}`);
    if (setClauses.length > 1) {
      await db.query(`UPDATE users SET ${setClauses.join(', ')} WHERE id = ${idParam}::uuid`, p.values);
    }
  },
};

interface TicketDbRow {
  id: string;
  ticket_number: string;
  order_id: string | null;
  category: string;
  subject: string;
  description: string | null;
  status: string;
  priority: string;
  assigned_to: string | null;
  assigned_to_name: string | null;
  resolved_at: Date | null;
  created_at: Date;
  updated_at: Date;
  cursor_ts: string;
}

// BR-329: the assignee's display name is a scalar subquery (not a join) so `findTicket ... FOR UPDATE`
// locks only the ticket row, never the assignee's users row.
const TICKET_COLUMNS = `st.id, st.ticket_number, st.order_id, st.category, st.subject, st.description, st.status,
  st.priority, st.assigned_to, (SELECT au.full_name FROM users au WHERE au.id = st.assigned_to) AS assigned_to_name,
  st.resolved_at, st.created_at, COALESCE(st.updated_at, st.created_at) AS updated_at,
  ${microTs('st.created_at')} AS cursor_ts`;

function toTicket(row: TicketDbRow): TicketRow {
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    orderId: row.order_id,
    category: row.category,
    subject: row.subject,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assignedToUserId: row.assigned_to,
    assignedToName: row.assigned_to_name,
    resolvedAt: iso(row.resolved_at),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    cursorTs: row.cursor_ts,
  };
}
