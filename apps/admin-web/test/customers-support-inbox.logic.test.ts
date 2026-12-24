/**
 * Central customer support inbox (BR-328), ticket assignment (BR-329) and the reply composer
 * (BR-97), ported from the Super Admin mobile flow (Dev: apps/mobile/src/roles/admin/screens/
 * warehouse/customers/{supportInbox,supportAssign,mappers}.ts, CustomerSupportInboxScreen.tsx,
 * CustomerSupportDetailScreen.tsx, api/customers.ts). Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  customerDetailBack,
  parseOrigin,
  supportDetailBack,
  toSupportTicketDetail,
  toSupportTicketRow,
  type AdminCustomerSupportTicketDetailDto,
} from '../src/app/features/customers/customers.logic';
import {
  SUPPORT_ASSIGNEE_ROLES,
  SUPPORT_INBOX_ASSIGNEE_FILTERS,
  SUPPORT_INBOX_STATUS_FILTERS,
  assignableAdminsParams,
  canAssignTicket,
  canOpenSupportInbox,
  canReplyToTicket,
  filterInboxRows,
  supportActionError,
  supportInboxParams,
  supportReplyBody,
  toAssignableAdmins,
  toSupportInboxRow,
  type AdminCustomerSupportInboxItemDto,
} from '../src/app/features/customers/support-inbox.logic';

const NOW = new Date('2026-12-23T06:00:00Z');

function item(o: Partial<AdminCustomerSupportInboxItemDto> = {}): AdminCustomerSupportInboxItemDto {
  return {
    id: '00000000-0000-4000-8000-0000000000t1',
    ticketNumber: 'TCK-0042',
    categoryCode: 'DAMAGED',
    subject: 'Tomatoes squashed',
    status: 'OPEN',
    priority: 'NORMAL',
    assignedTo: null,
    messageCount: 3,
    resolvedAt: null,
    createdAt: '2026-12-20T04:30:00Z',
    updatedAt: '2026-12-20T04:30:00Z',
    customerId: '00000000-0000-4000-8000-000000000006',
    customerName: 'Srini',
    customerCode: 'CUST-0006',
    ...o,
  };
}

const can = (codes: string[]) => (c: string) => codes.includes(c);

describe('BR-328: inbox request', () => {
  it('status chips in mobile order, mapped to the server filter (All sends none)', () => {
    assert.deepEqual(
      SUPPORT_INBOX_STATUS_FILTERS.map((f) => f.label),
      ['All', 'Open', 'In Progress', 'Resolved', 'Closed'],
    );
    assert.deepEqual(
      SUPPORT_INBOX_ASSIGNEE_FILTERS.map((f) => f.label),
      ['All', 'Assigned to me', 'Unassigned'],
    );
    assert.deepEqual(supportInboxParams('all', 'any', undefined), {});
    assert.deepEqual(supportInboxParams('inProgress', 'me', 'c2'), { status: 'IN_PROGRESS', assignee: 'me', cursor: 'c2' });
    assert.deepEqual(supportInboxParams('closed', 'unassigned', undefined), { status: 'CLOSED', assignee: 'unassigned' });
  });
  it('the inbox entry is offered only with customer.support_history.view (fail closed)', () => {
    assert.equal(canOpenSupportInbox(can(['customer.support_history.view'])), true);
    assert.equal(canOpenSupportInbox(can([])), false);
  });
});

describe('BR-328: inbox rows', () => {
  it('row: ticket number, subject · category, customer, status, message count, assignee', () => {
    const r = toSupportInboxRow(item(), NOW);
    assert.equal(r.ticketNumber, 'TCK-0042');
    assert.equal(r.customerName, 'Srini');
    assert.equal(r.customerId, '00000000-0000-4000-8000-000000000006');
    assert.equal(r.subjectLine, 'Tomatoes squashed · Damaged');
    assert.equal(r.statusLabel, 'Open');
    assert.equal(r.messageCountLabel, '3 messages');
    assert.equal(r.assigneeLine, 'Assigned to: Unassigned');
    assert.equal(toSupportInboxRow(item({ assignedTo: { id: 'u1', name: 'Asha' } }), NOW).assigneeLine, 'Assigned to: Asha');
  });
  it('search narrows the loaded rows by ticket number, subject, customer name or code', () => {
    const rows = [toSupportInboxRow(item(), NOW), toSupportInboxRow(item({ id: 'x2', ticketNumber: 'TCK-0099', subject: 'Late', customerName: 'Lakshmi', customerCode: 'CUST-0001' }), NOW)];
    assert.deepEqual(filterInboxRows(rows, '').map((r) => r.ticketNumber), ['TCK-0042', 'TCK-0099']);
    assert.deepEqual(filterInboxRows(rows, 'tck-0099').map((r) => r.ticketNumber), ['TCK-0099']);
    assert.deepEqual(filterInboxRows(rows, 'squashed').map((r) => r.ticketNumber), ['TCK-0042']);
    assert.deepEqual(filterInboxRows(rows, 'lakshmi').map((r) => r.ticketNumber), ['TCK-0099']);
    assert.deepEqual(filterInboxRows(rows, 'cust-0006').map((r) => r.ticketNumber), ['TCK-0042']);
  });
  it('CANCELLED reads "Cancelled"', () => {
    assert.equal(toSupportTicketRow(item({ status: 'CANCELLED' }), NOW).statusLabel, 'Cancelled');
  });
});

describe('BR-328: inbox navigation', () => {
  it('a ticket opened from the inbox goes back to the inbox; otherwise to the customer Support History', () => {
    assert.equal(parseOrigin('inbox'), 'inbox');
    assert.deepEqual(supportDetailBack('inbox'), { view: 'support_inbox' });
    assert.deepEqual(supportDetailBack('hub'), { view: 'support_history' });
    assert.deepEqual(supportDetailBack(undefined), { view: 'support_history' });
  });
  it('the removed support-mode directory origin is no longer recognised', () => {
    assert.equal(parseOrigin('support'), undefined);
    assert.equal(parseOrigin('gst'), undefined);
    assert.deepEqual(customerDetailBack('hub'), { view: 'dashboard' });
    assert.deepEqual(customerDetailBack('directory'), { view: 'customer_list' });
  });
});

describe('BR-329: assignment', () => {
  it('the control is offered only with support.ticket.manage_any and never on a CLOSED ticket', () => {
    const manager = can(['support.ticket.manage_any']);
    assert.equal(canAssignTicket(manager, 'open'), true);
    assert.equal(canAssignTicket(manager, 'closed'), false);
    assert.equal(canAssignTicket(can([]), 'open'), false);
  });
  it('the picker asks the admin directory per eligible role: ACTIVE, 100 a page', () => {
    assert.deepEqual([...SUPPORT_ASSIGNEE_ROLES], ['SUPER_ADMIN', 'TOHFA_ADMIN']);
    assert.deepEqual(assignableAdminsParams(), [
      { role: 'SUPER_ADMIN', status: 'ACTIVE', limit: 100 },
      { role: 'TOHFA_ADMIN', status: 'ACTIVE', limit: 100 },
    ]);
  });
  it('the picker list: ACTIVE eligible admins, once each, sorted by name, id and name only', () => {
    const admins = toAssignableAdmins([
      { id: 'b', fullName: 'Zara', status: 'ACTIVE', roleCode: 'TOHFA_ADMIN', email: 'z@x.in' },
      { id: 'a', fullName: 'Asha', status: 'ACTIVE', roles: ['SUPER_ADMIN'] },
      { id: 'a', fullName: 'Asha', status: 'ACTIVE', roleCode: 'SUPER_ADMIN' },
      { id: 'c', fullName: 'Old', status: 'DISABLED', roleCode: 'SUPER_ADMIN' },
      { id: 'd', fullName: 'Ware', status: 'ACTIVE', roleCode: 'MAIN_WH_ADMIN' },
    ]);
    assert.deepEqual(admins, [
      { id: 'a', name: 'Asha' },
      { id: 'b', name: 'Zara' },
    ]);
  });
  it('a failed action reads "<prefix> · <error>"', () => {
    assert.equal(
      supportActionError('The assignment was not saved', { problem: { code: 'FORBIDDEN', status: 403, title: 'x' } }),
      'The assignment was not saved · You do not have permission to do this.',
    );
  });
});

describe('BR-97: reply composer', () => {
  it('sends only the trimmed message; blank or over 2000 characters cannot be sent', () => {
    assert.deepEqual(supportReplyBody('  Hello there  '), { message: 'Hello there' });
    assert.equal(supportReplyBody('   '), null);
    assert.equal(supportReplyBody('x'.repeat(2001)), null);
    assert.deepEqual(supportReplyBody('x'.repeat(2000)), { message: 'x'.repeat(2000) });
  });
  it('BR-97d: the composer needs BOTH customer.support_history.view and support.ticket.respond, and an open ticket', () => {
    const both = can(['customer.support_history.view', 'support.ticket.respond']);
    assert.equal(canReplyToTicket(both, true), true);
    assert.equal(canReplyToTicket(both, false), false);
    assert.equal(canReplyToTicket(can(['support.ticket.respond']), true), false);
    assert.equal(canReplyToTicket(can(['customer.support_history.view']), true), false);
  });
  it('BR-97i: a CLOSED ticket takes no replies; every other status does', () => {
    const d = (status: string): AdminCustomerSupportTicketDetailDto =>
      ({ ...item({ status }), description: '', messages: [] }) as AdminCustomerSupportTicketDetailDto;
    assert.equal(toSupportTicketDetail(d('CLOSED'), NOW).canReply, false);
    assert.equal(toSupportTicketDetail(d('OPEN'), NOW).canReply, true);
    assert.equal(toSupportTicketDetail(d('RESOLVED'), NOW).canReply, true);
  });
  it('a 422 shows the field message the server gave inline', () => {
    assert.equal(
      supportActionError('The reply was not sent', {
        problem: { code: 'VALIDATION_FAILED', status: 422, title: 'x', detail: 'One or more fields are invalid.', errors: { 'body.message': ['A reply must not name a farmer'] } },
      }),
      'The reply was not sent · A reply must not name a farmer',
    );
  });
});
