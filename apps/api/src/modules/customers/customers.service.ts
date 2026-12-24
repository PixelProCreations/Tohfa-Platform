/**
 * SWA Module 7 (Customers): business logic. Takes a ResolvedScope, never a Request.
 *
 * Rules enforced here:
 *  - BR-91  visibility: every route first asks the repo whether the customer is inside the
 *           actor's access; outside is 404 with ONE detail string for "unknown" and "not yours".
 *  - BR-92  masking: serializers are allow-lists built from the access (`masked`), never a role.
 *  - BR-90  purchases/orders/issues are built field by field; a column added to a repo row cannot
 *           reach a response.
 *  - BR-93  the wallet is read-only; this service has no wallet write at all.
 *  - BR-97  support threads: for a masked actor, internal notes naming a farmer are dropped and
 *           farmer text elsewhere is redacted; a reply naming a farmer is refused 422 for every
 *           actor; the reply and its audit row share one transaction (BR-35).
 *  - BR-92a / BR-97g  the same masked actor never sees the customer's own stored mobile (no run of
 *           more than four of its digits) or e-mail in ticket text either: a customer types them
 *           into tickets ("call me on ..."), and the ticket shapes are otherwise contact-free.
 *  - BR-328 the central support inbox: every visible customer's tickets in one list, the BR-91
 *           predicate applied in SQL for `own`, each row redacted with its own customer's BR-97
 *           redaction (the same `ticket()` / `message()` serializers as the per-customer list).
 *  - BR-329 assigning a customer ticket to an admin (`support.ticket.manage_any`): the farmer
 *           help-desk pattern (support-tickets.service.ts assignTicket) on `support_tickets`: row
 *           locked, CLOSED refused, the assignee must be a live admin holding the same code, the
 *           audit row on the same transaction. Every ticket shape carries `assignedTo`.
 *  - BR-98  the active window is read from system_config on every request.
 *  - BR-323 the GST & business record status (`gstRecord()`, one function for list and detail);
 *           GST registration fields need `customer.gst_details.manage`; the audit image names the
 *           changed fields and never carries contact or address values.
 */
import { fromPaise, parseMoney, type Money } from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Executor } from '../../db/pool.js';
import { pool, withTransaction } from '../../db/pool.js';
import { ScopeLevel } from '@tohfa/shared-types';
import { AppError } from '../../http/problem.js';
import { logger } from '../../logger.js';
import { assertMayGrantRole } from '../../rbac/roleExclusivity.js';
import { type ResolvedScope } from '../../rbac/requirePermission.js';
import {
  buildRedactor,
  composeRedactors,
  customerAccess,
  decodeNameKey,
  decodeSortKey,
  decodeTimeKey,
  encodeSortKey,
  encodeTimeKey,
  maskMobile,
  type CustomerAccess,
  type Redactor,
  type TimeKey,
} from './customers.policy.js';
import { gstRecord } from './gstRecord.js';
import {
  customersRepo,
  type CustomerListRow,
  type CustomerRow,
  type WalletSummaryRow,
  type CustomersRepo,
  type Fetched,
  type InboxTicketRow,
  type IssueRow,
  type MessageRow,
  type OrderRow,
  type PurchaseRow,
  type TicketRow,
} from './customers.repo.js';
import type {
  AdminCustomerDashboardResponse,
  AdminCustomerDetail,
  AdminCustomerIssue,
  AdminCustomerListItem,
  AdminCustomerListResponse,
  AdminCustomerOrder,
  AdminCustomerPurchase,
  AdminCustomerSupportInboxItem,
  AdminCustomerSupportMessage,
  AdminCustomerSupportTicket,
  AdminCustomerSupportTicketDetail,
  AdminCustomerWalletSummary,
  AdminTicketStatus,
  AdminWalletTransaction,
  AssignTicketBody,
  CreateCustomerBody,
  CreateCustomerResponse,
  CustomerDashboardPeriod,
  ListCustomersQuery,
  PageMeta,
  PageQuery,
  Paged,
  ReplyBody,
  SupportInboxQuery,
  UpdateCustomerBody,
} from './customers.schema.js';

/**
 * BR-98i: the documented fallback when `system_config.active_customer_window_days` is missing or
 * invalid. The configured value always wins; this is never used while the row exists.
 */
export const DEFAULT_ACTIVE_CUSTOMER_WINDOW_DAYS = 90;

/** BR-323 rule 7: the `customer_addresses.label` a billing address gets when none is given. */
const BILLING_ADDRESS_LABEL = 'OFFICE';

export type TransactionRunner = <T>(fn: (tx: Executor) => Promise<T>) => Promise<T>;

export interface CustomersServiceDeps {
  repo: CustomersRepo;
  db: Executor;
  transaction: TransactionRunner;
  /** Warning sink for the BR-98i fallback. */
  log: (message: string, context: Record<string, unknown>) => void;
}

export interface CustomersService {
  create(scope: ResolvedScope, body: CreateCustomerBody): Promise<CreateCustomerResponse>;
  update(
    scope: ResolvedScope,
    gstScope: ResolvedScope | null,
    customerId: string,
    body: UpdateCustomerBody,
  ): Promise<AdminCustomerDetail>;
  list(scope: ResolvedScope, query: ListCustomersQuery): Promise<AdminCustomerListResponse>;
  dashboard(scope: ResolvedScope, period: CustomerDashboardPeriod): Promise<AdminCustomerDashboardResponse>;
  get(scope: ResolvedScope, customerId: string): Promise<AdminCustomerDetail>;
  listPurchases(scope: ResolvedScope, customerId: string, page: PageQuery): Promise<Paged<AdminCustomerPurchase>>;
  listOrders(scope: ResolvedScope, customerId: string, page: PageQuery): Promise<Paged<AdminCustomerOrder>>;
  getWallet(scope: ResolvedScope, customerId: string): Promise<AdminCustomerWalletSummary>;
  listWalletTransactions(scope: ResolvedScope, customerId: string, page: PageQuery): Promise<Paged<AdminWalletTransaction>>;
  getWalletTransaction(scope: ResolvedScope, customerId: string, txnId: string): Promise<AdminWalletTransaction>;
  listIssues(scope: ResolvedScope, customerId: string, page: PageQuery): Promise<Paged<AdminCustomerIssue>>;
  listSupportTickets(scope: ResolvedScope, customerId: string, page: PageQuery): Promise<Paged<AdminCustomerSupportTicket>>;
  getSupportTicket(scope: ResolvedScope, customerId: string, ticketId: string): Promise<AdminCustomerSupportTicketDetail>;
  /** BR-328: every visible customer's support tickets, newest first (`customer.support_history.view`). */
  listAllSupportTickets(scope: ResolvedScope, query: SupportInboxQuery): Promise<Paged<AdminCustomerSupportInboxItem>>;
  /**
   * `respondScope` is `support.ticket.respond` (authorises the write, names the actor);
   * `visibilityScope` is `customer.support_history.view` (decides which customers are visible).
   */
  reply(
    respondScope: ResolvedScope,
    visibilityScope: ResolvedScope,
    customerId: string,
    ticketId: string,
    body: ReplyBody,
  ): Promise<AdminCustomerSupportMessage>;
  /**
   * BR-329: assign the ticket to an admin, or un-assign it with null. `scope` is
   * `support.ticket.manage_any`; it also decides customer visibility (BR-91), so an out-of-scope
   * customer is the same 404 as an unknown ticket.
   */
  assignSupportTicket(
    scope: ResolvedScope,
    customerId: string,
    ticketId: string,
    body: AssignTicketBody,
  ): Promise<AdminCustomerSupportTicketDetail>;
}

/** BR-329: the code an assignee must hold (docs/rbac.json: SUPER_ADMIN and TOHFA_ADMIN). */
export const SUPPORT_ASSIGN_PERMISSION = 'support.ticket.manage_any';

// ---------------------------------------------------------------------------
// Errors. One detail per resource for "unknown" and "outside your scope" (BR-91c).
// ---------------------------------------------------------------------------
const customerNotFound = (): AppError =>
  new AppError('NOT_FOUND', { detail: 'No customer with that id is visible to you.' });
const walletNotFound = (): AppError => new AppError('NOT_FOUND', { detail: 'This customer has no wallet.' });
const txnNotFound = (): AppError =>
  new AppError('NOT_FOUND', { detail: "No wallet transaction with that id on this customer's wallet." });
const ticketNotFound = (): AppError =>
  new AppError('NOT_FOUND', { detail: 'No support ticket with that id for this customer.' });

// BR-160g: one 409 detail per identifier, shared by the pre-check and the unique-index backstop.
const emailTaken = (): AppError => new AppError('CONFLICT', { detail: 'A customer with this email already exists' });
const mobileTaken = (): AppError =>
  new AppError('CONFLICT', { detail: 'A customer with this mobile number already exists' });
const gstinTaken = (): AppError => new AppError('CONFLICT', { detail: 'A customer with this GSTIN already exists' });

/**
 * BR-160g: the pre-checks run inside the transaction but cannot see a concurrent, uncommitted
 * insert, so the partial unique indexes are the real guard. A lost race surfaces as pg 23505;
 * translate it to the same 409 the pre-check gives instead of letting it render as a 500.
 * Any other error (including other constraints) is rethrown unchanged.
 */
const UNIQUE_CONFLICTS: Record<string, () => AppError> = {
  uq_users_email_live: emailTaken,
  uq_users_mobile_live: mobileTaken,
  uq_customers_gstin: gstinTaken,
};

async function translateUniqueViolation<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === '23505') {
      const constraint = (error as { constraint?: unknown }).constraint;
      const toConflict = typeof constraint === 'string' ? UNIQUE_CONFLICTS[constraint] : undefined;
      if (toConflict !== undefined) throw toConflict();
    }
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Serializers (allow-lists)
// ---------------------------------------------------------------------------
type GstBusinessKeys =
  | 'contactPerson'
  | 'businessPhone'
  | 'businessEmail'
  | 'registeredBusinessName'
  | 'gstRegisteredAddress'
  | 'businessAddress'
  | 'gstRecordStatus'
  | 'missingRequired'
  | 'updatedAt';

/**
 * BR-323: the GST & business keys of a list item or detail. The status is computed from the full
 * row for every actor; the business phone, e-mail and billing address are personal data and are
 * ABSENT (not null) for a masked actor (BR-92).
 */
function gstBusiness(row: CustomerRow, masked: boolean): Pick<AdminCustomerDetail, GstBusinessKeys> {
  const out: Pick<AdminCustomerDetail, GstBusinessKeys> = {
    contactPerson: row.contactPerson,
    registeredBusinessName: row.registeredBusinessName,
    gstRegisteredAddress: row.gstRegisteredAddress,
    ...gstRecord(row),
    updatedAt: row.updatedAt,
  };
  if (!masked) {
    out.businessPhone = row.businessPhone;
    out.businessEmail = row.businessEmail;
    out.businessAddress = row.businessAddress;
  }
  return out;
}

function listItem(row: CustomerListRow, masked: boolean): AdminCustomerListItem {
  const item: AdminCustomerListItem = {
    id: row.id,
    customerCode: row.customerCode,
    name: row.fullName,
    mobileMasked: maskMobile(row.mobile),
    customerType: row.customerType,
    businessName: row.businessName,
    businessType: row.businessType,
    gstin: row.gstin,
    gstVerified: row.gstVerified,
    status: row.isActive ? 'ACTIVE' : 'INACTIVE',
    isNew: row.isNew,
    preferredWarehouseId: row.preferredWarehouseId,
    totalOrders: row.totalOrders,
    lastActivityAt: row.lastActivityAt,
    piiMasked: masked,
    createdAt: row.createdAt,
    issueCount: row.issueCount,
    ticketCount: row.ticketCount,
    ...gstBusiness(row, masked),
  };
  // BR-92: for a masked actor the keys are ABSENT, not null.
  if (!masked) {
    item.mobile = row.mobile;
    item.email = row.email;
  }
  return item;
}

const purchase = (r: PurchaseRow): AdminCustomerPurchase => ({
  orderId: r.orderId,
  orderNumber: r.orderNumber,
  channel: r.channel as AdminCustomerPurchase['channel'],
  warehouseId: r.warehouseId,
  productId: r.productId,
  productName: r.productName,
  grade: r.grade as AdminCustomerPurchase['grade'],
  qtyKg: r.qtyKg,
  unitPrice: parseMoney(r.unitPrice),
  lineTotal: parseMoney(r.lineTotal),
  purchasedAt: r.purchasedAt,
});

const order = (r: OrderRow): AdminCustomerOrder => ({
  id: r.id,
  orderNumber: r.orderNumber,
  channel: r.channel as AdminCustomerOrder['channel'],
  status: r.status as AdminCustomerOrder['status'],
  paymentStatus: r.paymentStatus as AdminCustomerOrder['paymentStatus'],
  paymentMethod: r.paymentMethod as AdminCustomerOrder['paymentMethod'],
  warehouseId: r.warehouseId,
  itemCount: r.itemCount,
  totalAmount: parseMoney(r.totalAmount),
  invoiceNumber: r.invoiceNumber,
  placedAt: r.placedAt,
  completedAt: r.completedAt,
});

/**
 * `return_requests` has no number column, so `reference` is derived: `RET-` + the first 8 hex
 * characters of the id, upper-cased (openapi `AdminCustomerIssue.reference`). It is a display
 * label, not an identifier (`id` is). `refundAmount` is present only once an inspection has
 * accepted a quantity.
 */
function issue(r: IssueRow): AdminCustomerIssue {
  const out: AdminCustomerIssue = {
    id: r.id,
    kind: 'RETURN',
    reference: `RET-${r.id.slice(0, 8).toUpperCase()}`,
    orderId: r.orderId,
    orderNumber: r.orderNumber,
    status: r.status as AdminCustomerIssue['status'],
    reason: r.reason,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
  };
  if (r.refundAmount !== null) out.refundAmount = parseMoney(r.refundAmount);
  return out;
}

/**
 * support_tickets.status stores INVESTIGATING where every admin support API (this one and
 * /admin/support-tickets) says IN_PROGRESS; documented in openapi and BR-97.
 */
function ticketStatus(dbStatus: string): AdminTicketStatus {
  return dbStatus === 'INVESTIGATING' ? 'IN_PROGRESS' : (dbStatus as AdminTicketStatus);
}

/** The inverse of `ticketStatus`, for a status filter (BR-328). */
function storedTicketStatus(apiStatus: AdminTicketStatus): string {
  return apiStatus === 'IN_PROGRESS' ? 'INVESTIGATING' : apiStatus;
}

/**
 * What a masked (`own`) actor's ticket text goes through. `farmer` alone decides whether an
 * internal note is dropped (BR-97); `text` (farmer identity + the customer's own contact details,
 * BR-92a) is what every shown string is redacted with. null = scope `all`, nothing is redacted.
 */
interface TicketRedaction {
  farmer: Redactor;
  text: Redactor;
}

/** No `closedAt`: support_tickets records no close time, so the shape has no such key. */
function ticket(r: TicketRow, messageCount: number, redaction: TicketRedaction | null): AdminCustomerSupportTicket {
  return {
    id: r.id,
    ticketNumber: r.ticketNumber,
    categoryCode: r.category as AdminCustomerSupportTicket['categoryCode'],
    subject: redaction === null ? r.subject : redaction.text.redact(r.subject).text,
    status: ticketStatus(r.status),
    priority: r.priority as AdminCustomerSupportTicket['priority'],
    // BR-329: id and display name only. Not redacted: it names an admin, never a farmer or the customer.
    assignedTo: r.assignedToUserId === null ? null : { id: r.assignedToUserId, name: r.assignedToName ?? '' },
    messageCount,
    resolvedAt: r.resolvedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

/**
 * BR-97 for one message. `redaction === null` means scope `all`: the thread is returned as stored.
 * For a masked actor an internal note that names a farmer is dropped entirely (null); any other
 * message has farmer text and the customer's own contact details replaced and is flagged
 * `redacted` (BR-92a).
 */
function message(m: MessageRow, redaction: TicketRedaction | null): AdminCustomerSupportMessage | null {
  let body = m.body;
  let attachment = m.attachmentKey;
  let redacted = false;
  if (redaction !== null) {
    const namesFarmer = redaction.farmer.matches(m.body);
    const attachmentNamesFarmer = attachment !== null && redaction.farmer.matches(attachment);
    if (m.isInternal && (namesFarmer || attachmentNamesFarmer)) return null;
    const bodyOut = redaction.text.redact(m.body);
    const attachmentRedacted = attachment !== null && redaction.text.matches(attachment);
    body = bodyOut.text;
    if (attachmentRedacted) attachment = null;
    redacted = bodyOut.changed || attachmentRedacted;
  }
  return {
    id: m.id,
    ticketId: m.ticketId,
    senderUserId: m.senderUserId,
    senderRole: m.senderRole,
    message: body,
    isInternal: m.isInternal,
    redacted,
    attachmentUrl: attachment,
    createdAt: m.createdAt,
  };
}

function page<T, R>(fetchedRows: Fetched<T>, map: (row: T) => R, key: (row: T) => string): Paged<R> {
  const last = fetchedRows.rows[fetchedRows.rows.length - 1];
  const meta: PageMeta =
    fetchedRows.hasMore && last !== undefined
      ? { nextCursor: key(last), hasMore: true }
      : { nextCursor: null, hasMore: false };
  return { items: fetchedRows.rows.map(map), page: meta };
}

const timeCursor = (row: { cursorTs: string }, id: string): string => encodeTimeKey({ ts: row.cursorTs, id });
const afterTime = (cursor: string | undefined): TimeKey | undefined =>
  cursor === undefined ? undefined : decodeTimeKey(cursor);

// ---------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------
/**
 * BR-129: a SUM in integer paise (text, from SQL) as Money. Refuses a non-safe integer rather than
 * let a float round it (CLAUDE.md 2.2).
 */
function paiseToMoney(text: string): Money {
  const paise = Number(text);
  if (!Number.isSafeInteger(paise)) throw new Error(`wallet total paise out of range: ${text}`);
  return fromPaise(paise);
}

export function createCustomersService(deps: Partial<CustomersServiceDeps> = {}): CustomersService {
  const repo = deps.repo ?? customersRepo;
  const db = deps.db ?? pool;
  const transaction: TransactionRunner = deps.transaction ?? ((fn) => withTransaction(fn));
  const log = deps.log ?? ((msg, context) => logger.warn(context, msg));

  async function windowDays(executor: Executor): Promise<number> {
    const configured = await repo.readActiveWindowDays(executor);
    if (configured !== null) return configured;
    log('system_config.active_customer_window_days is missing or invalid; using the documented default', {
      fallback: DEFAULT_ACTIVE_CUSTOMER_WINDOW_DAYS,
    });
    return DEFAULT_ACTIVE_CUSTOMER_WINDOW_DAYS;
  }

  /** BR-91: resolves the access and throws the shared 404 when the customer is not visible. */
  async function visibleAccess(executor: Executor, scope: ResolvedScope, customerId: string): Promise<CustomerAccess> {
    const access = customerAccess(scope);
    if (!(await repo.isVisible(executor, customerId, access))) throw customerNotFound();
    return access;
  }

  /** The redactor for this customer's farmers (BR-97), shared by the masked read and the reply check. */
  async function farmerRedactor(executor: Executor, customerId: string, orderIds: string[]): Promise<Redactor> {
    const identity = await repo.farmerIdentityTerms(executor, customerId, orderIds);
    return buildRedactor(identity.terms, identity.personNames, { phones: identity.phones ?? [] });
  }

  /** null for an unmasked actor (no redaction); farmer identity + the customer's contact otherwise. */
  async function redactionFor(access: CustomerAccess, customerId: string, orderIds: string[]): Promise<TicketRedaction | null> {
    if (!access.masked) return null;
    const farmer = await farmerRedactor(db, customerId, orderIds);
    const contact = await repo.customerContact(db, customerId);
    const contactRedactor = buildRedactor([], [], {
      phones: contact === null ? [] : [contact.mobile],
      emails: contact === null || contact.email === null ? [] : [contact.email],
    });
    return { farmer, text: composeRedactors(farmer, contactRedactor) };
  }

  /** The detail allow-list of one ticket (BR-97 redaction for a masked actor), shared by GET and assign. */
  async function ticketDetail(
    executor: Executor,
    access: CustomerAccess,
    customerId: string,
    row: TicketRow,
  ): Promise<AdminCustomerSupportTicketDetail> {
    const redaction = await redactionFor(access, customerId, row.orderId === null ? [] : [row.orderId]);
    const messages = (await repo.listMessages(executor, [row.id]))
      .map((m) => message(m, redaction))
      .filter((m): m is AdminCustomerSupportMessage => m !== null);
    const description = row.description ?? '';
    return {
      ...ticket(row, messages.length, redaction),
      description: redaction === null ? description : redaction.text.redact(description).text,
      messages,
    };
  }

  return {
    async create(scope, body) {
      if (body.customerType !== 'RETAIL' && (!body.businessName || body.businessName.trim() === '')) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Business name is required for B2B and HORECA customers',
        });
      }

      // The whole transaction is wrapped so a 23505 is translated after the rollback (BR-160g).
      return translateUniqueViolation(() => transaction(async (tx) => {
        if (body.gstin) {
          const conflict = await repo.findCustomerGstinConflict(tx, body.gstin);
          if (conflict) throw gstinTaken();
        }

        if (body.preferredWarehouseId) {
          const whValid = await repo.checkWarehouseActive(tx, body.preferredWarehouseId);
          if (!whValid) {
            throw new AppError('VALIDATION_FAILED', {
              detail: 'Preferred warehouse not found or inactive',
            });
          }
        }

        const existingUser = await repo.findLiveUserByMobile(tx, body.mobile);
        let userId: string;
        let linkedToExistingUser = false;

        // BR-160g: a supplied email must not belong to any OTHER live user. When the mobile links an
        // existing user (BR-160b) and the email is that same user's, it is not a conflict; the link
        // path never writes the email, so an existing account's address is never overwritten here.
        if (body.email) {
          const emailOwner = await repo.findLiveUserByEmail(tx, body.email);
          if (emailOwner !== null && emailOwner.id !== existingUser?.id) throw emailTaken();
        }

        if (existingUser !== null) {
          const existingCustomer = await repo.findLiveCustomerByUserId(tx, existingUser.id);
          if (existingCustomer !== null) throw mobileTaken();

          const liveRoles = await repo.findLiveRolesByUserId(tx, existingUser.id);
          const hasFarmer = await repo.hasLiveFarmer(tx, existingUser.id);
          assertMayGrantRole({ roles: liveRoles, hasLiveFarmer: hasFarmer }, 'CUSTOMER');

          userId = existingUser.id;
          linkedToExistingUser = true;
          await repo.assignCustomerRole(tx, userId);
        } else {
          userId = await repo.insertUser(tx, {
            mobile: body.mobile,
            fullName: body.name,
            email: body.email,
          });
          linkedToExistingUser = false;
          await repo.assignCustomerRole(tx, userId);
        }

        const customerCode = await repo.generateCustomerCode(tx);
        const customerId = await repo.insertCustomer(tx, {
          userId,
          customerCode,
          customerType: body.customerType,
          businessName: body.businessName ?? null,
          businessType: body.businessType ?? null,
          gstin: body.gstin ?? null,
          preferredWarehouseId: body.preferredWarehouseId ?? null,
        });

        await repo.createWallet(tx, customerId);

        if (body.address) {
          const addrId = await repo.insertCustomerAddress(tx, {
            customerId,
            ...body.address,
            isDefault: true,
          });
          await repo.setDefaultAddress(tx, customerId, addrId);
        }

        if (body.businessAddress) {
          // BR-323 rule 7: customer_addresses.label is NOT NULL, so an unlabelled business
          // address is OFFICE; the row becomes the customer's billing address.
          const billingAddressId = await repo.insertCustomerAddress(tx, {
            customerId,
            ...body.businessAddress,
            label: body.businessAddress.label ?? BILLING_ADDRESS_LABEL,
            isDefault: false,
          });
          await repo.updateCustomer(tx, customerId, { billingAddressId });
        }

        const auditAction = linkedToExistingUser ? 'customer.role_attached' : 'customer.record.create';
        const auditMessage = linkedToExistingUser
          ? `Attached CUSTOMER role to existing user ${userId}`
          : `Created user ${userId} and customer`;

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: auditAction,
          entityType: 'customer',
          entityId: customerId,
          after: {
            customerId,
            customerCode,
            userId,
            mobile: body.mobile,
            linkedToExistingUser,
            message: auditMessage,
          },
        });

        const access = customerAccess(scope);
        const res: CreateCustomerResponse = {
          id: customerId,
          customerCode,
          userId,
          name: body.name,
          mobileMasked: maskMobile(body.mobile),
          customerType: body.customerType,
          businessName: body.businessName ?? null,
          businessType: body.businessType ?? null,
          gstin: body.gstin ?? null,
          gstVerified: false,
          preferredWarehouseId: body.preferredWarehouseId ?? null,
          linkedToExistingUser,
          createdAt: new Date().toISOString(),
        };

        if (!access.masked) {
          res.mobile = body.mobile;
          res.email = body.email ?? null;
        }

        return res;
      }));
    },

    async update(scope, gstScope, customerId, body) {
      await visibleAccess(db, scope, customerId);
      const existing = await repo.getCustomerById(db, customerId);
      if (existing === null) throw customerNotFound();

      // BR-160e / BR-323: GST registration fields need a mutating customer.gst_details.manage scope.
      const touchesGst = GST_FIELDS.some((field) => body[field] !== undefined);
      if (touchesGst) {
        if (gstScope === null || gstScope.level === ScopeLevel.VIEW) {
          throw new AppError('FORBIDDEN', {
            detail: 'Requires customer.gst_details.manage permission to edit GST details',
          });
        }
        if (body.gstin !== undefined && body.gstin !== null) {
          const conflict = await repo.findCustomerGstinConflict(db, body.gstin, customerId);
          if (conflict) throw gstinTaken();
        }
      }

      // BR-160g: an edited email must not belong to another live user; keeping (or re-casing) the
      // customer's own address is fine, because the owner found is this customer's own user.
      if (body.email) {
        const emailOwner = await repo.findLiveUserByEmail(db, body.email);
        if (emailOwner !== null && emailOwner.id !== existing.userId) throw emailTaken();
      }

      if (body.preferredWarehouseId !== undefined && body.preferredWarehouseId !== null) {
        const whValid = await repo.checkWarehouseActive(db, body.preferredWarehouseId);
        if (!whValid) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'Preferred warehouse not found or inactive',
          });
        }
      }

      const resultingType = body.customerType ?? existing.customerType;
      const resultingBusinessName = body.businessName !== undefined ? body.businessName : existing.businessName;
      if (resultingType !== 'RETAIL' && (!resultingBusinessName || resultingBusinessName.trim() === '')) {
        throw new AppError('VALIDATION_FAILED', {
          detail: 'Business name is required for B2B and HORECA customers',
        });
      }

      // Wrapped so a lost email / GSTIN race (23505) is the same 409 as the pre-check (BR-160g).
      return translateUniqueViolation(() => transaction(async (tx) => {
        if (body.name !== undefined || body.email !== undefined) {
          await repo.updateUser(tx, existing.userId, {
            fullName: body.name,
            email: body.email,
          });
        }

        let gstVerified: boolean | undefined = undefined;
        if (body.gstin !== undefined && body.gstin !== existing.gstin) {
          gstVerified = false;
        }

        // BR-323 rule 7: the billing address stays a customer_addresses row (never the default);
        // a replacement is a new row, and the old one is retired only if nothing else uses it.
        let billingAddressId: string | null | undefined = undefined;
        if (body.businessAddress === null) {
          billingAddressId = null;
        } else if (body.businessAddress !== undefined) {
          billingAddressId = await repo.insertCustomerAddress(tx, {
            customerId,
            ...body.businessAddress,
            label: body.businessAddress.label ?? BILLING_ADDRESS_LABEL,
            isDefault: false,
          });
        }

        await repo.updateCustomer(tx, customerId, {
          customerType: body.customerType,
          businessName: body.businessName,
          businessType: body.businessType,
          gstin: body.gstin,
          gstVerified,
          preferredWarehouseId: body.preferredWarehouseId,
          contactPerson: body.contactPerson,
          businessPhone: body.businessPhone,
          businessEmail: body.businessEmail,
          registeredBusinessName: body.registeredBusinessName,
          gstRegisteredAddress: body.gstRegisteredAddress,
          billingAddressId,
        });

        const previousBilling = existing.businessAddress;
        if (billingAddressId !== undefined && previousBilling !== null && previousBilling.id !== billingAddressId) {
          await repo.retireBillingAddress(tx, customerId, previousBilling.id);
        }

        if (body.address) {
          const addrId = await repo.insertCustomerAddress(tx, {
            customerId,
            ...body.address,
            isDefault: true,
          });
          await repo.setDefaultAddress(tx, customerId, addrId);
        }

        // BR-323 rule 8: field NAMES only for personal data and addresses; the pre-existing
        // non-personal keys (name, type, business name, GSTIN, verified) keep their before/after.
        const changedFields = Object.keys(body).filter((key) => body[key as keyof UpdateCustomerBody] !== undefined);
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'customer.profile.edit',
          entityType: 'customer',
          entityId: customerId,
          changedFields,
          before: {
            name: existing.fullName,
            customerType: existing.customerType,
            businessName: existing.businessName,
            gstin: existing.gstin,
            gstVerified: existing.gstVerified,
          },
          after: {
            name: body.name ?? existing.fullName,
            customerType: resultingType,
            businessName: resultingBusinessName,
            gstin: body.gstin !== undefined ? body.gstin : existing.gstin,
            gstVerified: gstVerified !== undefined ? gstVerified : existing.gstVerified,
            changedFields,
            valueFreeFields: changedFields.filter((field) => VALUE_FREE_AUDIT_FIELDS.has(field)),
          },
        });

        const updated = await repo.findCustomer(tx, customerId, customerAccess(scope), await windowDays(tx));
        if (updated === null) throw customerNotFound();
        const wallet = await repo.findWallet(tx, customerId);
        return detailOf(repo, tx, updated, wallet, customerAccess(scope).masked);
      }));
    },

    async list(scope, query) {
      const access = customerAccess(scope);
      const days = await windowDays(db);
      // BR-115: the default `name` sort keeps its original cursor (`after`); every other sort
      // pages on (sort value, id) and refuses a cursor minted for another sort (422).
      const sort = query.sort ?? 'name';
      const cursorArgs =
        query.cursor === undefined
          ? {}
          : sort === 'name'
            ? { after: decodeNameKey(query.cursor) }
            : { afterSort: decodeSortKey(query.cursor, sort) };
      const fetchedRows = await repo.listCustomers(db, {
        access,
        windowDays: days,
        limit: query.limit,
        ...(query.q === undefined ? {} : { q: query.q }),
        ...(query.status === undefined ? {} : { status: query.status }),
        ...(query.crop === undefined ? {} : { crop: query.crop }),
        ...(query.grade === undefined ? {} : { grade: query.grade }),
        ...(query.from === undefined ? {} : { from: query.from }),
        ...(query.to === undefined ? {} : { to: query.to }),
        ...(query.segment === undefined ? {} : { segment: query.segment }),
        ...(query.gstRecord === undefined ? {} : { gstRecord: query.gstRecord }),
        ...(sort === 'name' ? {} : { sort }),
        ...cursorArgs,
      });
      // BR-91e / BR-91j: the summary counts the whole visible set (not the page, not the filters).
      // `individual` and `business` are the hub's two labels: RETAIL is "Individual", B2B and
      // HORECA are both "Business" (the same grouping as the directory's type chips).
      // BR-323: `individual`, `business` and `businessIncomplete` are origin/Dev's top-level keys;
      // they are derived from the same counts as byType, so summary.business === byType.business.
      const counts = await repo.summarize(db, access, days);
      const individual = counts.retail;
      const business = counts.b2b + counts.horeca;
      const summary = {
        total: counts.total,
        active: counts.active,
        new: counts.new,
        individual,
        business,
        businessIncomplete: counts.businessIncomplete,
        byType: { retail: counts.retail, b2b: counts.b2b, horeca: counts.horeca, individual, business },
      };
      const paged = page(
        fetchedRows,
        (row) => listItem(row, access.masked),
        (row) => encodeSortKey({ sort, value: sort === 'name' ? row.fullName : row.sortCursor, id: row.id }),
      );
      return { ...paged, summary };
    },

    async dashboard(scope, period) {
      const access = customerAccess(scope);
      const data = await repo.dashboard(db, access, period);
      return {
        period,
        total: data.total,
        individual: data.individual,
        business: data.business,
        detailsPending: data.detailsPending,
        newRegistrations: data.newRegistrations,
        recentOrders: data.recentOrders,
        registrationsTrend: data.registrationsTrend,
      };
    },

    async get(scope, customerId) {
      const access = customerAccess(scope);
      const row = await repo.findCustomer(db, customerId, access, await windowDays(db));
      if (row === null) throw customerNotFound();
      const wallet = await repo.findWallet(db, customerId);
      return detailOf(repo, db, row, wallet, access.masked);
    },

    async listPurchases(scope, customerId, query) {
      const access = await visibleAccess(db, scope, customerId);
      const rows = await repo.listPurchases(db, customerId, { access, limit: query.limit, ...optionalAfter(query.cursor) });
      return page(rows, purchase, (r) => timeCursor(r, r.itemId));
    },

    async listOrders(scope, customerId, query) {
      const access = await visibleAccess(db, scope, customerId);
      const rows = await repo.listOrders(db, customerId, { access, limit: query.limit, ...optionalAfter(query.cursor) });
      return page(rows, order, (r) => timeCursor(r, r.id));
    },

    async getWallet(scope, customerId) {
      await visibleAccess(db, scope, customerId);
      const wallet = await repo.findWallet(db, customerId);
      if (wallet === null) throw walletNotFound();
      return {
        customerId,
        walletId: wallet.walletId,
        balance: parseMoney(wallet.ledgerBalance),
        totalCredited: paiseToMoney(wallet.totalCreditedPaise),
        totalUsed: paiseToMoney(wallet.totalUsedPaise),
        currency: 'INR',
        status: wallet.status as AdminCustomerWalletSummary['status'],
        transactionCount: wallet.transactionCount,
        lastTransactionAt: wallet.lastTransactionAt,
      };
    },

    async listWalletTransactions(scope, customerId, query) {
      await visibleAccess(db, scope, customerId);
      const wallet = await repo.findWallet(db, customerId);
      if (wallet === null) throw walletNotFound();
      const rows = await repo.listWalletTransactions(db, wallet.walletId, afterTime(query.cursor), query.limit);
      return page(rows, (r) => r.txn, (r) => timeCursor(r, r.txn.id));
    },

    async getWalletTransaction(scope, customerId, txnId) {
      await visibleAccess(db, scope, customerId);
      const wallet = await repo.findWallet(db, customerId);
      if (wallet === null) throw txnNotFound();
      const txn = await repo.findWalletTransaction(db, wallet.walletId, txnId);
      if (txn === null) throw txnNotFound();
      return txn;
    },

    async listIssues(scope, customerId, query) {
      const access = await visibleAccess(db, scope, customerId);
      const rows = await repo.listIssues(db, customerId, { access, limit: query.limit, ...optionalAfter(query.cursor) });
      return page(rows, issue, (r) => timeCursor(r, r.id));
    },

    async listSupportTickets(scope, customerId, query) {
      const access = await visibleAccess(db, scope, customerId);
      const rows = await repo.listTickets(db, customerId, afterTime(query.cursor), query.limit);
      const ticketIds = rows.rows.map((t) => t.id);
      const orderIds = rows.rows.flatMap((t) => (t.orderId === null ? [] : [t.orderId]));
      const redaction = await redactionFor(access, customerId, orderIds);
      const messages = await repo.listMessages(db, ticketIds);
      const visibleCount = new Map<string, number>();
      for (const m of messages) {
        if (message(m, redaction) !== null) visibleCount.set(m.ticketId, (visibleCount.get(m.ticketId) ?? 0) + 1);
      }
      return page(rows, (t) => ticket(t, visibleCount.get(t.id) ?? 0, redaction), (t) => timeCursor(t, t.id));
    },

    async getSupportTicket(scope, customerId, ticketId) {
      const access = await visibleAccess(db, scope, customerId);
      const row = await repo.findTicket(db, customerId, ticketId);
      if (row === null) throw ticketNotFound();
      return ticketDetail(db, access, customerId, row);
    },

    async listAllSupportTickets(scope, query) {
      const access = customerAccess(scope);
      // Fail closed without a query: a scope that confines to nothing sees an empty inbox, not 403.
      if (access.denyAll) return { items: [], page: { nextCursor: null, hasMore: false } };
      const rows = await repo.listAllTickets(db, {
        access,
        limit: query.limit,
        ...(query.status === undefined ? {} : { status: storedTicketStatus(query.status) }),
        // BR-329: `me` is the caller (from the resolved scope, never from the query).
        ...(query.assignee === undefined
          ? {}
          : { assignedTo: query.assignee === 'me' ? scope.userId : query.assignee === 'unassigned' ? null : query.assignee }),
        ...optionalAfter(query.cursor),
      });

      // BR-97 / BR-92a: the redaction list is per customer (their farmers, their contact), so a
      // masked actor's page is redacted customer by customer, never with one merged list.
      const redactions = new Map<string, TicketRedaction | null>();
      for (const customerId of new Set(rows.rows.map((r) => r.customerId))) {
        const orderIds = rows.rows.flatMap((r) => (r.customerId === customerId && r.orderId !== null ? [r.orderId] : []));
        redactions.set(customerId, await redactionFor(access, customerId, orderIds));
      }
      const redactionOf = (r: InboxTicketRow): TicketRedaction | null => redactions.get(r.customerId) ?? null;

      const customerOf = new Map(rows.rows.map((r) => [r.id, r.customerId]));
      const visibleCount = new Map<string, number>();
      for (const m of await repo.listMessages(db, rows.rows.map((r) => r.id))) {
        const redaction = redactions.get(customerOf.get(m.ticketId) ?? '') ?? null;
        if (message(m, redaction) !== null) visibleCount.set(m.ticketId, (visibleCount.get(m.ticketId) ?? 0) + 1);
      }
      return page(
        rows,
        (r): AdminCustomerSupportInboxItem => ({
          ...ticket(r, visibleCount.get(r.id) ?? 0, redactionOf(r)),
          customerId: r.customerId,
          customerName: r.customerName,
          customerCode: r.customerCode,
        }),
        (r) => timeCursor(r, r.id),
      );
    },

    async reply(respondScope, visibilityScope, customerId, ticketId, body) {
      return transaction(async (tx) => {
        const access = customerAccess(visibilityScope);
        if (!(await repo.isVisible(tx, customerId, access))) throw customerNotFound();
        const row = await repo.findTicket(tx, customerId, ticketId, true);
        if (row === null) throw ticketNotFound();
        if (row.status === 'CLOSED') {
          throw new AppError('CONFLICT', { detail: 'The ticket is closed; a closed ticket takes no further replies.' });
        }

        // BR-97c / BR-16: a reply is customer-facing, so it may never carry a farmer identity,
        // whatever the actor's scope. Refused, not silently rewritten: the author must know.
        const redactor = await farmerRedactor(tx, customerId, row.orderId === null ? [] : [row.orderId]);
        const attachmentKey = body.attachmentUrl ?? null;
        if (redactor.matches(body.message) || (attachmentKey !== null && redactor.matches(attachmentKey))) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'The reply names a farmer or farm. Remove it before sending (BR-97, BR-16).',
            errors: { 'body.message': ['Must not name a farmer, farm, village or location.'] },
          });
        }

        const stored = await repo.insertMessage(tx, {
          ticketId: row.id,
          senderUserId: respondScope.userId,
          body: body.message,
          attachmentKey,
        });

        // BR-35 / BR-97f: one audit row, ids only, on the same transaction as the insert.
        const [warehouseId] = visibilityScope.warehouseIds;
        await writeAuditLog(tx, {
          actorId: respondScope.userId,
          actorRole: respondScope.roleCode,
          actionCode: 'support.ticket.respond',
          entityType: 'support_message',
          entityId: stored.id,
          ...(warehouseId === undefined ? {} : { warehouseId }),
          after: { messageId: stored.id, ticketId: row.id, customerId },
        });

        return {
          id: stored.id,
          ticketId: row.id,
          senderUserId: respondScope.userId,
          senderRole: respondScope.roleCode,
          message: body.message,
          isInternal: false,
          redacted: false,
          attachmentUrl: attachmentKey,
          createdAt: stored.createdAt,
        };
      });
    },

    async assignSupportTicket(scope, customerId, ticketId, body) {
      const assigneeId = body.assignedToUserId;
      return transaction(async (tx) => {
        const access = customerAccess(scope);
        if (!(await repo.isVisible(tx, customerId, access))) throw customerNotFound();
        // Locked first so the CLOSED check and the write see the same row (a concurrent close cannot slip in).
        const row = await repo.findTicket(tx, customerId, ticketId, true);
        if (row === null) throw ticketNotFound();
        if (row.status === 'CLOSED') {
          throw new AppError('INVALID_STATE_TRANSITION', {
            detail: 'Cannot change the assignee of a closed support ticket.',
          });
        }

        // null un-assigns. A non-null assignee must be a live admin who can work the queue; checked
        // here so a bad id is a clear 422 rather than a foreign-key 500.
        if (assigneeId !== null && !(await repo.userHoldsPermission(tx, assigneeId, SUPPORT_ASSIGN_PERMISSION))) {
          throw new AppError('VALIDATION_FAILED', {
            detail: 'assignedToUserId must be an active admin user who can manage support tickets.',
            errors: { 'body.assignedToUserId': ['Must be an active admin who holds support.ticket.manage_any.'] },
          });
        }

        // Same assignee again: nothing changes, so nothing is written and nothing is audited (the
        // audit trail records changes, and a replayed request must not look like a second action).
        if (row.assignedToUserId === assigneeId) return ticketDetail(tx, access, customerId, row);

        if (!(await repo.updateTicketAssignment(tx, customerId, ticketId, assigneeId))) throw ticketNotFound();

        // BR-35: one audit row, ids only, on the same transaction as the update.
        const [warehouseId] = scope.warehouseIds;
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'customer_support_ticket.assign',
          entityType: 'support_ticket',
          entityId: row.id,
          ...(warehouseId === undefined ? {} : { warehouseId }),
          before: { assignedToUserId: row.assignedToUserId, customerId },
          after: { assignedToUserId: assigneeId, customerId },
          changedFields: ['assignedToUserId'],
        });

        const updated = await repo.findTicket(tx, customerId, ticketId);
        if (updated === null) throw ticketNotFound();
        return ticketDetail(tx, access, customerId, updated);
      });
    },
  };
}

/** The detail allow-list, shared by GET and PATCH. `addresses` is read only for an unmasked actor. */
async function detailOf(
  repo: CustomersRepo,
  executor: Executor,
  row: CustomerRow,
  wallet: WalletSummaryRow | null,
  masked: boolean,
): Promise<AdminCustomerDetail> {
  const detail: AdminCustomerDetail = {
    id: row.id,
    customerCode: row.customerCode,
    name: row.fullName,
    mobileMasked: maskMobile(row.mobile),
    customerType: row.customerType,
    businessName: row.businessName,
    businessType: row.businessType,
    gstin: row.gstin,
    gstVerified: row.gstVerified,
    status: row.isActive ? 'ACTIVE' : 'INACTIVE',
    isNew: row.isNew,
    preferredWarehouseId: row.preferredWarehouseId,
    totalOrders: row.totalOrders,
    lifetimeValue: parseMoney(row.lifetimeValue),
    walletBalance: parseMoney(wallet?.ledgerBalance ?? '0'),
    lastOrderAt: row.lastOrderAt,
    lastActivityAt: row.lastActivityAt,
    piiMasked: masked,
    createdAt: row.createdAt,
    ...gstBusiness(row, masked),
    invoicesIssued: await repo.countIssuedInvoices(executor, row.id),
  };
  if (!masked) {
    detail.mobile = row.mobile;
    detail.email = row.email;
    detail.addresses = await repo.listAddresses(executor, row.id);
  }
  return detail;
}

/**
 * BR-323: PATCH fields that are GST registration details (need `customer.gst_details.manage`).
 * origin/Dev also lists `gstVerified` here; that admin-settable verification flag is not ported to
 * this branch, so the BR-160e behaviour stands (a GSTIN change resets gst_verified to false).
 */
const GST_FIELDS = ['gstin', 'registeredBusinessName', 'gstRegisteredAddress'] as const;

/**
 * BR-323 rule 8: the audit image names changed fields; these are personal data or addresses and
 * their VALUES never enter audit_log (or a log line).
 */
const VALUE_FREE_AUDIT_FIELDS = new Set(['email', 'contactPerson', 'businessPhone', 'businessEmail', 'gstRegisteredAddress', 'address', 'businessAddress']);

function optionalAfter(cursor: string | undefined): { after?: TimeKey } {
  return cursor === undefined ? {} : { after: decodeTimeKey(cursor) };
}

/** The production instance. */
export const customersService: CustomersService = createCustomersService();
