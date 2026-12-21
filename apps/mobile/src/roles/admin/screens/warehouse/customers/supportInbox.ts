/**
 * BR-328: pure logic of the central customer support inbox (no React, so it is unit-tested).
 *
 * The inbox lists every customer support ticket the server lets the caller see
 * (GET /admin/customers/support-tickets): SUPER_ADMIN / TOHFA_ADMIN every customer, MAIN_WH_ADMIN /
 * SUB_WH_ADMIN only the customers visible under BR-91. The app never narrows or widens that: the
 * gates below only decide whether to OFFER the entry and the reply composer; the server re-checks
 * every call (root CLAUDE.md 2.1).
 */
import type { AdminCustomerSupportInboxItemDto, SupportTicketStatus } from '../../../api/customers';
import type { TranslationKey } from '../../../i18n';
import { toSupportTicketRow } from './mappers';
import type { CustomerRef, PermissionCheck, SupportTicketRow } from './types';

/** docs/rbac.json: decides who sees the inbox, and which customers (BR-91). */
export const SUPPORT_INBOX_PERMISSION = 'customer.support_history.view';

/** docs/rbac.json: authorises the reply; the inbox code is ALSO required (BR-97d double gate). */
export const SUPPORT_REPLY_PERMISSION = 'support.ticket.respond';

/** One inbox row: the ticket row plus the customer it belongs to (id, name, code; BR-92). */
export interface SupportInboxRow extends SupportTicketRow {
  customer: CustomerRef;
  messageCount: number;
}

export function toSupportInboxRow(dto: AdminCustomerSupportInboxItemDto, now: Date): SupportInboxRow {
  return {
    ...toSupportTicketRow(dto, now),
    customer: { id: dto.customerId, name: dto.customerName, code: dto.customerCode },
    messageCount: dto.messageCount,
  };
}

export type SupportInboxFilter = 'all' | 'open' | 'inProgress' | 'resolved' | 'closed';

/** The status chips, in display order. */
export const SUPPORT_INBOX_STATUS_FILTERS: readonly { value: SupportInboxFilter; labelKey: TranslationKey }[] = [
  { value: 'all', labelKey: 'customers.supportInbox.filter.all' },
  { value: 'open', labelKey: 'customers.supportInbox.filter.open' },
  { value: 'inProgress', labelKey: 'customers.supportInbox.filter.inProgress' },
  { value: 'resolved', labelKey: 'customers.supportInbox.filter.resolved' },
  { value: 'closed', labelKey: 'customers.supportInbox.filter.closed' },
];

const FILTER_STATUS: Readonly<Record<Exclude<SupportInboxFilter, 'all'>, SupportTicketStatus>> = {
  open: 'OPEN',
  inProgress: 'IN_PROGRESS',
  resolved: 'RESOLVED',
  closed: 'CLOSED',
};

/** The server-side `status` filter; `all` sends none. */
export function supportInboxStatusParam(filter: SupportInboxFilter): SupportTicketStatus | undefined {
  return filter === 'all' ? undefined : FILTER_STATUS[filter];
}

/** Offer the inbox entry only to a caller holding the inbox code (fail closed without a checker). */
export function canOpenSupportInbox(can: PermissionCheck | undefined): boolean {
  return can?.(SUPPORT_INBOX_PERMISSION) === true;
}

/**
 * Offer the reply composer only with BOTH codes (BR-97d) and while the ticket takes replies
 * (`canReply`: not CLOSED, BR-97i).
 */
export function canReplyToTicket(can: PermissionCheck | undefined, ticketTakesReplies: boolean): boolean {
  return ticketTakesReplies && can?.(SUPPORT_INBOX_PERMISSION) === true && can(SUPPORT_REPLY_PERMISSION) === true;
}

/** Narrow the loaded rows by ticket number, subject or customer name / code (client-side, loaded rows only). */
export function matchesInboxSearch(row: SupportInboxRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return true;
  return [row.ticketNumber, row.subject, row.customer.name ?? '', row.customer.code ?? ''].some((v) => v.toLowerCase().includes(q));
}
