/**
 * BR-317: the central customer support inbox in the admin app.
 *
 *   - api: `listCustomerSupportInbox` GETs /admin/customers/support-tickets with only status,
 *     cursor and limit (never a warehouseId, BR-30: the server scopes, BR-91),
 *   - pure logic (screens/warehouse/customers/supportInbox.ts): the row view model, the status
 *     filter, and the two gates (open the inbox; reply = both codes and a ticket that is not CLOSED),
 *   - who gets the entry: exactly the roles docs/rbac.json grants customer.support_history.view
 *     (SUPER/TOHFA all, MAIN/SUB own); FARMER_ADMIN none,
 *   - wiring, by reading the sources (screens cannot render in this plain-Node vitest),
 *   - every new string exists in English AND Tamil.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ClientModule from '../../../shell/api/client';

vi.mock('../../../shell/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientModule>();
  return {
    ...actual,
    request: vi.fn(async () => ({ items: [], page: { nextCursor: null, hasMore: false } })),
  };
});

import { request } from '../../../shell/api/client';
import { listCustomerSupportInbox, type AdminCustomerSupportInboxItemDto } from '../api/customers';
import { makeCan } from '../permissions/can';
import { DEMO_ROLE_PERMISSIONS } from '../permissions/demoGrants';
import { SUPER_ADMIN_PERMISSIONS } from '../permissions/superAdminGrants';
import {
  SUPPORT_INBOX_PERMISSION,
  SUPPORT_INBOX_STATUS_FILTERS,
  SUPPORT_REPLY_PERMISSION,
  canOpenSupportInbox,
  canReplyToTicket,
  supportInboxStatusParam,
  toSupportInboxRow,
} from '../screens/warehouse/customers/supportInbox';

const requestMock = vi.mocked(request);
beforeEach(() => vi.clearAllMocks());

const ROOT = path.join(__dirname, '..', '..', '..', '..', '..', '..');
const ADMIN = path.join(__dirname, '..');
const read = (...parts: string[]) => fs.readFileSync(path.join(ADMIN, ...parts), 'utf8');

const CUSTOMER = '55555555-5555-4555-8555-555555555555';
const TICKET = '77777777-7777-4777-8777-777777777777';

function anItem(overrides: Partial<AdminCustomerSupportInboxItemDto> = {}): AdminCustomerSupportInboxItemDto {
  return {
    id: TICKET,
    ticketNumber: 'TKT-2026-00001',
    categoryCode: 'QUALITY',
    subject: 'Carrots were soft',
    status: 'OPEN',
    priority: 'NORMAL',
    assignedTo: null,
    messageCount: 2,
    resolvedAt: null,
    createdAt: '2026-12-16T10:00:00.000Z',
    updatedAt: '2026-12-16T10:00:00.000Z',
    customerId: CUSTOMER,
    customerName: 'Lakshmi Narayan',
    customerCode: 'CUS-0001',
    ...overrides,
  };
}

describe('BR-317 api: listCustomerSupportInbox', () => {
  it('BR-317: GETs /admin/customers/support-tickets, sending only status, cursor and limit', async () => {
    await listCustomerSupportInbox();
    expect(requestMock.mock.calls.at(-1)![0]).toBe('/admin/customers/support-tickets');
    await listCustomerSupportInbox({ status: 'IN_PROGRESS', cursor: 'c-1', limit: 50 });
    expect(requestMock.mock.calls.at(-1)![0]).toBe('/admin/customers/support-tickets?status=IN_PROGRESS&cursor=c-1&limit=50');
  });

  it('BR-317 / BR-30: never sends a warehouseId, whatever a caller passes', async () => {
    await listCustomerSupportInbox({ warehouseId: 'x' } as unknown as Parameters<typeof listCustomerSupportInbox>[0]);
    expect(requestMock.mock.calls.at(-1)![0]).toBe('/admin/customers/support-tickets');
  });
});

describe('BR-317 pure logic', () => {
  it('BR-317: a row carries the ticket fields and the customer it belongs to (id, name, code), never a contact field', () => {
    const row = toSupportInboxRow(anItem(), new Date('2026-12-17T10:00:00.000Z'));
    expect(row.ticketNumber).toBe('TKT-2026-00001');
    expect(row.subject).toBe('Carrots were soft');
    expect(row.customer).toEqual({ id: CUSTOMER, name: 'Lakshmi Narayan', code: 'CUS-0001' });
    expect(row.status).toBe('open');
    expect(JSON.stringify(row)).not.toMatch(/mobile|email|farmer/i);
  });

  it('BR-317: a CANCELLED ticket (BR-196) shows as cancelled, not unknown', () => {
    const row = toSupportInboxRow(anItem({ status: 'CANCELLED' }), new Date());
    expect(row.status).toBe('cancelled');
  });

  it('BR-317: the status filter maps to the API vocabulary; All sends no status', () => {
    expect(SUPPORT_INBOX_STATUS_FILTERS.map((f) => f.value)).toEqual(['all', 'open', 'inProgress', 'resolved', 'closed']);
    expect(supportInboxStatusParam('all')).toBeUndefined();
    expect(supportInboxStatusParam('open')).toBe('OPEN');
    expect(supportInboxStatusParam('inProgress')).toBe('IN_PROGRESS');
    expect(supportInboxStatusParam('resolved')).toBe('RESOLVED');
    expect(supportInboxStatusParam('closed')).toBe('CLOSED');
  });

  it('BR-317: the inbox opens only with customer.support_history.view', () => {
    expect(SUPPORT_INBOX_PERMISSION).toBe('customer.support_history.view');
    expect(canOpenSupportInbox(makeCan(['customer.support_history.view']))).toBe(true);
    expect(canOpenSupportInbox(makeCan(['support.ticket.respond', 'customer.list.view']))).toBe(false);
    expect(canOpenSupportInbox(undefined)).toBe(false);
  });

  it('BR-317 / BR-97d / BR-97i: reply needs BOTH customer.support_history.view and support.ticket.respond, and a ticket that is not CLOSED', () => {
    expect(SUPPORT_REPLY_PERMISSION).toBe('support.ticket.respond');
    const both = makeCan(['customer.support_history.view', 'support.ticket.respond']);
    expect(canReplyToTicket(both, true)).toBe(true);
    expect(canReplyToTicket(both, false)).toBe(false);
    expect(canReplyToTicket(makeCan(['customer.support_history.view']), true)).toBe(false);
    expect(canReplyToTicket(makeCan(['support.ticket.respond']), true)).toBe(false);
  });
});

describe('BR-317 who gets the entry', () => {
  const rbac = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'rbac.json'), 'utf8')) as {
    permissions: Array<{ code: string; grants: Record<string, string> }>;
  };
  const grants = rbac.permissions.find((p) => p.code === 'customer.support_history.view')!.grants;

  it('BR-317: docs/rbac.json grants the inbox code to SUPER/TOHFA (all) and MAIN/SUB (own), and not to FARMER_ADMIN', () => {
    expect(grants).toMatchObject({ SUPER_ADMIN: 'all', TOHFA_ADMIN: 'all', MAIN_WH_ADMIN: 'own', SUB_WH_ADMIN: 'own', FARMER_ADMIN: 'none' });
  });

  it('BR-317: the app\'s grant tables agree: the warehouse admins and the super admin hold it', () => {
    expect(DEMO_ROLE_PERMISSIONS.SUB_WH_ADMIN).toContain('customer.support_history.view');
    expect(DEMO_ROLE_PERMISSIONS.MAIN_WH_ADMIN).toContain('customer.support_history.view');
    expect(SUPER_ADMIN_PERMISSIONS).toContain('customer.support_history.view');
  });
});

describe('BR-317 wiring (source-reading)', () => {
  const FLOW = read('screens', 'warehouse', 'customers', 'CustomersFlow.tsx');
  const LIST = read('screens', 'warehouse', 'customers', 'CustomersListScreen.tsx');
  const INBOX = read('screens', 'warehouse', 'customers', 'CustomerSupportInboxScreen.tsx');
  const DETAIL = read('screens', 'warehouse', 'customers', 'CustomerSupportDetailScreen.tsx');
  const DATA = read('screens', 'warehouse', 'customers', 'useCustomersData.ts');
  const MGMT_FLOW = read('screens', 'customers-management', 'CustomersManagementFlow.tsx');
  const MGMT = read('screens', 'customers-management', 'CustomersManagementScreen.tsx');
  const FARMER_SUPPORT = read('screens', 'dashboard', 'AdminSupportScreen.tsx');

  it('BR-317: the customers flow has the SupportInbox route, and a row opens the existing ticket detail for ITS customer', () => {
    expect(FLOW).toMatch(/case 'SupportInbox':/);
    expect(FLOW).toMatch(/<CustomerSupportInboxScreen/);
    expect(FLOW).toMatch(/navigate\('SupportDetail', \{ customer: row\.customer, ticket: row \}\)/);
  });

  it('BR-317: the customers list (MAIN / SUB / TOHFA hosts) offers the entry only when the flow passes it, and the flow passes it only with the inbox code', () => {
    expect(FLOW).toMatch(/onOpenSupportInbox=\{canOpenSupportInbox\(base\.can\) \? \(\) => navigate\('SupportInbox'\) : undefined\}/);
    expect(LIST).toMatch(/onOpenSupportInbox \?/);
  });

  it('BR-317: the Customers Management hub (SUPER / TOHFA) has a gated quick action that opens the same flow on SupportInbox', () => {
    expect(MGMT).toMatch(/canOpenSupportInbox\(can\)/);
    expect(MGMT_FLOW).toMatch(/initialScreen="SupportInbox"/);
    expect(MGMT_FLOW).toMatch(/setSubScreen\('supportInbox'\)/);
  });

  it('BR-317: the inbox reads the server list (server-side status filter), never filters by warehouse itself', () => {
    // BR-318 adds the server-side assignee filter alongside status.
    expect(DATA).toMatch(/listCustomerSupportInbox\(\{ status, (assignee, )?cursor \}, signal\)/);
    expect(INBOX).not.toMatch(/warehouseId/);
  });

  it('BR-317: the ticket detail offers a reply only through canReplyToTicket, and a reply refreshes the inbox too', () => {
    expect(DETAIL).toMatch(/canReplyToTicket\(can, detail\.canReply\)/);
    expect(DATA).toMatch(/resource: 'supportInbox'/);
  });

  it('BR-317: the farmer helpdesk (AdminSupportScreen, /admin/support-tickets) is left as it was', () => {
    expect(FARMER_SUPPORT).toMatch(/from '\.\.\/\.\.\/api\/supportTickets'/);
    expect(FARMER_SUPPORT).not.toMatch(/listCustomerSupportInbox|CustomerSupportInbox/);
  });

  it('BR-317: the new screen uses theme tokens, not hex colours', () => {
    expect(INBOX).not.toMatch(/['"`]#[0-9A-Fa-f]{3,8}['"`]/);
  });
});

describe('BR-317 strings', () => {
  const en = JSON.parse(read('i18n', 'customerSupportInbox.en.json')) as Record<string, string>;
  const ta = JSON.parse(read('i18n', 'customerSupportInbox.ta.json')) as Record<string, string>;

  it('BR-317: every key has an English and a Tamil string, and the Tamil is not a copy of the English', () => {
    expect(Object.keys(en).length).toBeGreaterThan(0);
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(en[key]!.trim(), key).not.toBe('');
      expect(ta[key]!.trim(), key).not.toBe('');
      expect(ta[key], key).not.toBe(en[key]);
    }
  });

  it('BR-317: every t() key the inbox sources use exists in the English catalogue', async () => {
    const { en: catalogue } = await import('../i18n');
    const used = [INBOX_SRC(), read('screens', 'warehouse', 'customers', 'supportInbox.ts')]
      .flatMap((src) => [...src.matchAll(/'((?:customers\.supportInbox|customers\.support\.status)\.[A-Za-z0-9_.]+)'/g)].map((m) => m[1]!));
    expect(used.length).toBeGreaterThan(0);
    for (const key of used) expect(Object.prototype.hasOwnProperty.call(catalogue, key), key).toBe(true);
  });
});

function INBOX_SRC(): string {
  return read('screens', 'warehouse', 'customers', 'CustomerSupportInboxScreen.tsx');
}
