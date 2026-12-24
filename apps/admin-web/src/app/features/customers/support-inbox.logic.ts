/**
 * Pure logic of the central customer support inbox (BR-328), ticket assignment (BR-329) and the
 * reply composer (BR-97). No Angular, so plain-Node tests cover it
 * (test/customers-support-inbox.logic.test.ts).
 *
 * Copied rule for rule from the Super Admin mobile flow, the source of truth (Dev:
 * apps/mobile/src/roles/admin/screens/warehouse/customers/{supportInbox,supportAssign,mappers}.ts
 * and api/customers.ts). Who sees which tickets is the SERVER's (BR-91): the gates below only decide
 * whether to OFFER the inbox, the composer and the assignment control; the server re-checks every
 * call (root CLAUDE.md §2.1).
 */
import {
  CUSTOMER_SUPPORT_PERMISSION,
  errorMessage,
  toSupportTicketRow,
  type AdminCustomerSupportTicketDto,
  type SupportTicketRow,
  type TicketUiStatus,
} from './customers.logic';
import { SUPPORT_ASSIGN_STRINGS as ASSIGN, SUPPORT_INBOX_STRINGS as INBOX } from './customers.strings';

// ─── Permissions (docs/rbac.json) ────────────────────────────────────────────

/** Decides who sees the inbox, and which customers (BR-91). */
export const SUPPORT_INBOX_PERMISSION = CUSTOMER_SUPPORT_PERMISSION;
/** Authorises the reply; the inbox code is ALSO required (BR-97d double gate). */
export const SUPPORT_REPLY_PERMISSION = 'support.ticket.respond';
/** Authorises assignment (SUPER_ADMIN, TOHFA_ADMIN), and is what an assignee must hold. */
export const SUPPORT_ASSIGN_PERMISSION = 'support.ticket.manage_any';

type Can = (code: string) => boolean;

export function canOpenSupportInbox(can: Can): boolean {
  return can(SUPPORT_INBOX_PERMISSION);
}

/** The composer needs BOTH codes (BR-97d) and a ticket that takes replies (not CLOSED, BR-97i). */
export function canReplyToTicket(can: Can, ticketTakesReplies: boolean): boolean {
  return ticketTakesReplies && can(SUPPORT_INBOX_PERMISSION) && can(SUPPORT_REPLY_PERMISSION);
}

/** The assignment control needs support.ticket.manage_any, and not on a CLOSED ticket (409 on the server). */
export function canAssignTicket(can: Can, status: TicketUiStatus): boolean {
  return status !== 'closed' && can(SUPPORT_ASSIGN_PERMISSION);
}

// ─── Inbox ───────────────────────────────────────────────────────────────────

/** AdminCustomerSupportInboxItem: the ticket plus its customer's id, name and code (BR-92). */
export interface AdminCustomerSupportInboxItemDto extends AdminCustomerSupportTicketDto {
  customerId: string;
  customerName: string;
  customerCode: string;
}

export type SupportTicketApiStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED' | 'CANCELLED';
export type SupportInboxFilter = 'all' | 'open' | 'inProgress' | 'resolved' | 'closed';
export type SupportInboxAssigneeFilter = 'any' | 'me' | 'unassigned';

export const SUPPORT_INBOX_STATUS_FILTERS: readonly { value: SupportInboxFilter; label: string }[] = [
  { value: 'all', label: INBOX.FILTER.all },
  { value: 'open', label: INBOX.FILTER.open },
  { value: 'inProgress', label: INBOX.FILTER.inProgress },
  { value: 'resolved', label: INBOX.FILTER.resolved },
  { value: 'closed', label: INBOX.FILTER.closed },
];

export const SUPPORT_INBOX_ASSIGNEE_FILTERS: readonly { value: SupportInboxAssigneeFilter; label: string }[] = [
  { value: 'any', label: ASSIGN.FILTER.any },
  { value: 'me', label: ASSIGN.FILTER.me },
  { value: 'unassigned', label: ASSIGN.FILTER.unassigned },
];

const FILTER_STATUS: Readonly<Record<Exclude<SupportInboxFilter, 'all'>, SupportTicketApiStatus>> = {
  open: 'OPEN',
  inProgress: 'IN_PROGRESS',
  resolved: 'RESOLVED',
  closed: 'CLOSED',
};

export interface SupportInboxParams {
  status?: SupportTicketApiStatus;
  /** `me` is resolved by the server from the token. */
  assignee?: 'me' | 'unassigned';
  cursor?: string;
  limit?: number;
}

/** GET /admin/customers/support-tickets query: the chips are the server's filters; `all`/`any` send none. */
export function supportInboxParams(
  filter: SupportInboxFilter,
  assignee: SupportInboxAssigneeFilter,
  cursor: string | undefined,
): SupportInboxParams {
  const params: SupportInboxParams = {};
  if (filter !== 'all') params.status = FILTER_STATUS[filter];
  if (assignee !== 'any') params.assignee = assignee;
  if (cursor !== undefined) params.cursor = cursor;
  return params;
}

export interface SupportInboxRow extends SupportTicketRow {
  customerId: string;
  customerName: string;
  customerCode: string;
  messageCountLabel: string;
  /** "Assigned to: Asha" / "Assigned to: Unassigned". */
  assigneeLine: string;
}

export function toSupportInboxRow(dto: AdminCustomerSupportInboxItemDto, now: Date): SupportInboxRow {
  const row = toSupportTicketRow(dto, now);
  return {
    ...row,
    customerId: dto.customerId,
    customerName: dto.customerName,
    customerCode: dto.customerCode,
    messageCountLabel: INBOX.MESSAGE_COUNT(dto.messageCount),
    assigneeLine: `${ASSIGN.ASSIGNED_TO}: ${row.assignee?.name ?? ASSIGN.UNASSIGNED}`,
  };
}

/** Narrow the loaded rows by ticket number, subject or customer name / code (client-side). */
export function filterInboxRows(rows: readonly SupportInboxRow[], query: string): SupportInboxRow[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...rows];
  return rows.filter((r) => [r.ticketNumber, r.subject, r.customerName, r.customerCode].some((v) => v.toLowerCase().includes(q)));
}

// ─── Assignment ──────────────────────────────────────────────────────────────

/** The roles docs/rbac.json grants support.ticket.manage_any to; the directory filters by role. */
export const SUPPORT_ASSIGNEE_ROLES = ['SUPER_ADMIN', 'TOHFA_ADMIN'] as const;
const ADMIN_DIRECTORY_PAGE = 100;

/** One GET /admin/accounts query per eligible role: ACTIVE accounts, one page of 100 (mobile). */
export function assignableAdminsParams(): { role: string; status: 'ACTIVE'; limit: number }[] {
  return SUPPORT_ASSIGNEE_ROLES.map((role) => ({ role, status: 'ACTIVE' as const, limit: ADMIN_DIRECTORY_PAGE }));
}

/** AdminAccountListItem, the keys this picker reads (`roleCode` per the API; `roles` as mobile reads it). */
export interface AdminAccountListItemDto {
  id: string;
  fullName: string;
  status: string;
  roleCode?: string;
  roles?: string[];
  email?: string | null;
}

export interface AssignableAdmin {
  id: string;
  name: string;
}

/** ACTIVE accounts holding an eligible role, once each, sorted by name; id and display name only. */
export function toAssignableAdmins(accounts: readonly AdminAccountListItemDto[]): AssignableAdmin[] {
  const eligible = new Set<string>(SUPPORT_ASSIGNEE_ROLES);
  const byId = new Map<string, AssignableAdmin>();
  for (const a of accounts) {
    const roles = [...(a.roles ?? []), ...(a.roleCode === undefined ? [] : [a.roleCode])];
    if (a.status !== 'ACTIVE' || !roles.some((r) => eligible.has(r))) continue;
    if (!byId.has(a.id)) byId.set(a.id, { id: a.id, name: a.fullName });
  }
  return [...byId.values()].sort((x, y) => x.name.localeCompare(y.name));
}

// ─── Reply ───────────────────────────────────────────────────────────────────

/** docs/openapi.yaml AdminCustomerSupportReplyRequest.message: 1-2000 characters after trimming. */
export const REPLY_MAX_LENGTH = 2000;

/** The reply body: the trimmed message only, or null when blank or too long to be accepted. */
export function supportReplyBody(text: string): { message: string } | null {
  const message = text.trim();
  if (message === '' || message.length > REPLY_MAX_LENGTH) return null;
  return { message };
}

/**
 * "<prefix> · <reason>" for a failed reply or assignment (mobile). A 422 shows the first field
 * message the server gave (e.g. a reply naming a farmer, BR-97c; an ineligible assignee), so the
 * reason is specific; anything else is the worded problem code.
 */
export function supportActionError(prefix: string, err: unknown): string {
  const problem = (err as { problem?: { code?: unknown; errors?: unknown } } | null)?.problem;
  if (problem?.code === 'VALIDATION_FAILED' && typeof problem.errors === 'object' && problem.errors !== null) {
    for (const messages of Object.values(problem.errors as Record<string, unknown>)) {
      const first = Array.isArray(messages) ? messages[0] : messages;
      if (typeof first === 'string' && first.trim() !== '') return `${prefix} · ${first}`;
    }
  }
  return `${prefix} · ${errorMessage(err)}`;
}
