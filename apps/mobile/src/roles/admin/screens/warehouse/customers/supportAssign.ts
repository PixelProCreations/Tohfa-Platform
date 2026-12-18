/**
 * BR-318: pure logic of customer support ticket assignment (no React, so it is unit-tested).
 *
 * Only SUPER_ADMIN and TOHFA_ADMIN (docs/rbac.json `support.ticket.manage_any`) may assign. Every
 * reader of a ticket sees its assignee; the gate below only decides whether to OFFER the control.
 * The server re-checks the code, the CLOSED state and the chosen admin (root CLAUDE.md 2.1).
 */
import type { TranslationKey } from '../../../i18n';
import type { PermissionCheck, TicketUiStatus } from './types';

export { SUPPORT_ASSIGNEE_ROLES, toAssignableAdmins, type AssignableAdmin } from '../../../api/customers';

/** docs/rbac.json: authorises assignment (and is what an assignee must hold). */
export const SUPPORT_ASSIGN_PERMISSION = 'support.ticket.manage_any';

/** Offer the control only to a holder, and not on a CLOSED ticket (409 on the server). Fails closed. */
export function canAssignTicket(can: PermissionCheck | undefined, status: TicketUiStatus): boolean {
  return status !== 'closed' && can?.(SUPPORT_ASSIGN_PERMISSION) === true;
}

export type SupportInboxAssigneeFilter = 'any' | 'me' | 'unassigned';

/** The assignee chips, in display order. */
export const SUPPORT_INBOX_ASSIGNEE_FILTERS: readonly { value: SupportInboxAssigneeFilter; labelKey: TranslationKey }[] = [
  { value: 'any', labelKey: 'customers.supportAssign.filter.any' },
  { value: 'me', labelKey: 'customers.supportAssign.filter.me' },
  { value: 'unassigned', labelKey: 'customers.supportAssign.filter.unassigned' },
];

/** The server-side `assignee` filter; `any` sends none. `me` is resolved by the server from the token. */
export function supportInboxAssigneeParam(filter: SupportInboxAssigneeFilter): 'me' | 'unassigned' | undefined {
  return filter === 'any' ? undefined : filter;
}
