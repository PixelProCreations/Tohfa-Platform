/**
 * BR-318: assigning a customer support ticket in the admin app.
 *
 *   - api: `assignCustomerSupportTicket` PATCHes .../assign with `{ assignedToUserId }` only;
 *     `listCustomerSupportInbox` sends `assignee`; `listAssignableSupportAdmins` reuses the existing
 *     /admin/accounts directory (ACTIVE SUPER_ADMIN and TOHFA_ADMIN),
 *   - pure logic (screens/warehouse/customers/supportAssign.ts): the gate, the assignee filter, the
 *     picker list, the row and detail mapping of `assignedTo`,
 *   - the role list agrees with docs/rbac.json `support.ticket.manage_any`,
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
import type { AdminAccountListItemDto } from '../api/adminAccounts';
import {
  assignCustomerSupportTicket,
  listAssignableSupportAdmins,
  listCustomerSupportInbox,
  type AdminCustomerSupportInboxItemDto,
  type AdminCustomerSupportTicketDetailDto,
} from '../api/customers';
import { makeCan } from '../permissions/can';
import { SUPER_ADMIN_PERMISSIONS } from '../permissions/superAdminGrants';
import { toSupportTicketDetail } from '../screens/warehouse/customers/mappers';
import {
  SUPPORT_ASSIGN_PERMISSION,
  SUPPORT_ASSIGNEE_ROLES,
  SUPPORT_INBOX_ASSIGNEE_FILTERS,
  canAssignTicket,
  supportInboxAssigneeParam,
  toAssignableAdmins,
} from '../screens/warehouse/customers/supportAssign';
import { toSupportInboxRow } from '../screens/warehouse/customers/supportInbox';

const requestMock = vi.mocked(request);
beforeEach(() => vi.clearAllMocks());

const ROOT = path.join(__dirname, '..', '..', '..', '..', '..', '..');
const ADMIN = path.join(__dirname, '..');
const read = (...parts: string[]) => fs.readFileSync(path.join(ADMIN, ...parts), 'utf8');

const CUSTOMER = '55555555-5555-4555-8555-555555555555';
const TICKET = '77777777-7777-4777-8777-777777777777';
const ADMIN_A = '33333333-3333-4333-8333-333333333333';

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

function anAccount(overrides: Partial<AdminAccountListItemDto> = {}): AdminAccountListItemDto {
  return { id: ADMIN_A, fullName: 'Priya Admin', email: null, roleCode: 'TOHFA_ADMIN', roles: ['TOHFA_ADMIN'], status: 'ACTIVE', zones: [], ...overrides };
}

describe('BR-318 api', () => {
  it('BR-318: assignCustomerSupportTicket PATCHes .../assign with { assignedToUserId } only; null un-assigns', async () => {
    await assignCustomerSupportTicket(CUSTOMER, TICKET, ADMIN_A);
    const [url, init] = requestMock.mock.calls.at(-1)! as [string, { method: string; body: unknown }];
    expect(url).toBe(`/admin/customers/${CUSTOMER}/support-tickets/${TICKET}/assign`);
    expect(init.method).toBe('PATCH');
    expect(init.body).toEqual({ assignedToUserId: ADMIN_A });
    await assignCustomerSupportTicket(CUSTOMER, TICKET, null);
    expect((requestMock.mock.calls.at(-1)![1] as { body: unknown }).body).toEqual({ assignedToUserId: null });
  });

  it('BR-318: the inbox sends assignee (me | unassigned) with status, cursor and limit, and still never a warehouseId', async () => {
    await listCustomerSupportInbox({ assignee: 'me' });
    expect(requestMock.mock.calls.at(-1)![0]).toBe('/admin/customers/support-tickets?assignee=me');
    await listCustomerSupportInbox({ status: 'OPEN', assignee: 'unassigned', limit: 5 });
    expect(requestMock.mock.calls.at(-1)![0]).toBe('/admin/customers/support-tickets?status=OPEN&assignee=unassigned&limit=5');
  });

  it('BR-318: the picker reuses GET /admin/accounts, one ACTIVE page per eligible role, merged without duplicates', async () => {
    requestMock.mockImplementation(async (url: string) =>
      url.includes('role=SUPER_ADMIN')
        ? { items: [anAccount({ id: 'a', fullName: 'Zed', roleCode: 'SUPER_ADMIN', roles: ['SUPER_ADMIN', 'TOHFA_ADMIN'] })], nextCursor: null, hasMore: false }
        : { items: [anAccount({ id: 'a', fullName: 'Zed', roles: ['SUPER_ADMIN', 'TOHFA_ADMIN'] }), anAccount({ id: 'b', fullName: 'Anu' })], nextCursor: null, hasMore: false },
    );
    const admins = await listAssignableSupportAdmins();
    const urls = requestMock.mock.calls.map((c) => c[0] as string);
    expect(urls).toEqual([
      '/admin/accounts?role=SUPER_ADMIN&status=ACTIVE&limit=100',
      '/admin/accounts?role=TOHFA_ADMIN&status=ACTIVE&limit=100',
    ]);
    expect(admins).toEqual([{ id: 'b', name: 'Anu' }, { id: 'a', name: 'Zed' }]);
    requestMock.mockReset();
  });
});

describe('BR-318 pure logic', () => {
  it('BR-318: the assign control is offered only with support.ticket.manage_any and a ticket that is not CLOSED (fail closed without a checker)', () => {
    expect(SUPPORT_ASSIGN_PERMISSION).toBe('support.ticket.manage_any');
    const holder = makeCan(['customer.support_history.view', 'support.ticket.manage_any']);
    expect(canAssignTicket(holder, 'open')).toBe(true);
    expect(canAssignTicket(holder, 'cancelled')).toBe(true);
    expect(canAssignTicket(holder, 'closed')).toBe(false);
    expect(canAssignTicket(makeCan(['customer.support_history.view', 'support.ticket.respond']), 'open')).toBe(false);
    expect(canAssignTicket(undefined, 'open')).toBe(false);
  });

  it('BR-318: the assignee chips are All / Assigned to me / Unassigned; All sends no assignee', () => {
    expect(SUPPORT_INBOX_ASSIGNEE_FILTERS.map((f) => f.value)).toEqual(['any', 'me', 'unassigned']);
    expect(supportInboxAssigneeParam('any')).toBeUndefined();
    expect(supportInboxAssigneeParam('me')).toBe('me');
    expect(supportInboxAssigneeParam('unassigned')).toBe('unassigned');
  });

  it('BR-318: the picker keeps ACTIVE accounts holding an eligible role, once each, sorted by name, as id + name only', () => {
    const list = toAssignableAdmins([
      anAccount({ id: '1', fullName: 'Meena' }),
      anAccount({ id: '2', fullName: 'Arun', roleCode: 'SUPER_ADMIN', roles: ['SUPER_ADMIN'] }),
      anAccount({ id: '1', fullName: 'Meena' }),
      anAccount({ id: '3', fullName: 'Disabled', status: 'DISABLED' }),
      anAccount({ id: '4', fullName: 'Warehouse', roleCode: 'MAIN_WH_ADMIN', roles: ['MAIN_WH_ADMIN'] }),
    ]);
    expect(list).toEqual([{ id: '2', name: 'Arun' }, { id: '1', name: 'Meena' }]);
  });

  it('BR-318: an inbox row and a ticket detail carry the assignee (id and name) or null', () => {
    const now = new Date('2026-12-17T10:00:00.000Z');
    expect(toSupportInboxRow(anItem(), now).assignee).toBeNull();
    expect(toSupportInboxRow(anItem({ assignedTo: { id: ADMIN_A, name: 'Priya Admin' } }), now).assignee).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
    const detailDto: AdminCustomerSupportTicketDetailDto = { ...anItem({ assignedTo: { id: ADMIN_A, name: 'Priya Admin' } }), description: '', messages: [] };
    expect(toSupportTicketDetail(detailDto, now).assignee).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
    // An older server that omits the key reads as unassigned, not as a crash.
    const { assignedTo: _omit, ...legacy } = anItem();
    expect(toSupportInboxRow(legacy as AdminCustomerSupportInboxItemDto, now).assignee).toBeNull();
  });
});

describe('BR-318 who may assign', () => {
  const rbac = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'rbac.json'), 'utf8')) as {
    permissions: Array<{ code: string; grants: Record<string, string> }>;
  };
  const grants = rbac.permissions.find((p) => p.code === 'support.ticket.manage_any')!.grants;

  it('BR-318: the picker roles are exactly the roles docs/rbac.json grants support.ticket.manage_any to', () => {
    const granted = Object.entries(grants).filter(([, scope]) => scope !== 'none').map(([role]) => role).sort();
    expect([...SUPPORT_ASSIGNEE_ROLES].sort()).toEqual(granted);
    expect(granted).toEqual(['SUPER_ADMIN', 'TOHFA_ADMIN']);
  });

  it('BR-318: the super admin grant table holds the code', () => {
    expect(SUPER_ADMIN_PERMISSIONS).toContain('support.ticket.manage_any');
  });
});

describe('BR-318 wiring (source-reading)', () => {
  const FLOW = read('screens', 'warehouse', 'customers', 'CustomersFlow.tsx');
  const INBOX = read('screens', 'warehouse', 'customers', 'CustomerSupportInboxScreen.tsx');
  const DETAIL = read('screens', 'warehouse', 'customers', 'CustomerSupportDetailScreen.tsx');
  const DATA = read('screens', 'warehouse', 'customers', 'useCustomersData.ts');

  it('BR-318: the detail shows "Assigned to" to every reader, and the control only through canAssignTicket', () => {
    expect(DETAIL).toMatch(/t\('customers\.supportAssign\.assignedTo'\)/);
    expect(DETAIL).toMatch(/canAssignTicket\(can, detail\.status\)/);
    // A server refusal (409 closed, 422 assignee) is shown, through the shared error-key mapping.
    expect(DETAIL).toMatch(/t\('customers\.supportAssign\.failed'\)} · \{t\(adminErrorKey\(error\)\)\}/);
    expect(DETAIL).toMatch(/error=\{assignError\}/);
  });

  it('BR-318: the flow wires the assign mutation and loads the picker only for a holder', () => {
    expect(FLOW).toMatch(/useSupportAssign\(warehouseId, customerId, ticketId\)/);
    expect(FLOW).toMatch(/useAssignableSupportAdmins\(canAssignTicket\(base\.can, 'open'\)\)/);
    expect(DATA).toMatch(/assignCustomerSupportTicket\(customerId, ticketId, assignedToUserId\)/);
    expect(DATA).toMatch(/inboxKey\(warehouseId\)/);
  });

  it('BR-318: the inbox shows the assignee on each row and sends the assignee chip to the server', () => {
    expect(INBOX).toMatch(/row\.assignee/);
    expect(INBOX).toMatch(/SUPPORT_INBOX_ASSIGNEE_FILTERS/);
    expect(DATA).toMatch(/listCustomerSupportInbox\(\{ status, assignee, cursor \}, signal\)/);
  });

  it('BR-318: the changed screens use theme tokens, not hex colours', () => {
    for (const src of [INBOX, DETAIL]) expect(src).not.toMatch(/['"`]#[0-9A-Fa-f]{3,8}['"`]/);
  });
});

describe('BR-318 strings', () => {
  const en = JSON.parse(read('i18n', 'customerSupportAssign.en.json')) as Record<string, string>;
  const ta = JSON.parse(read('i18n', 'customerSupportAssign.ta.json')) as Record<string, string>;

  it('BR-318: every key has an English and a Tamil string, and the Tamil is not a copy of the English', () => {
    expect(Object.keys(en).length).toBeGreaterThan(0);
    expect(Object.keys(ta).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(en[key]!.trim(), key).not.toBe('');
      expect(ta[key]!.trim(), key).not.toBe('');
      expect(ta[key], key).not.toBe(en[key]);
    }
  });

  it('BR-318: every customers.supportAssign key the sources use exists in the English catalogue', async () => {
    const { en: catalogue } = await import('../i18n');
    const sources = [
      read('screens', 'warehouse', 'customers', 'CustomerSupportDetailScreen.tsx'),
      read('screens', 'warehouse', 'customers', 'CustomerSupportInboxScreen.tsx'),
      read('screens', 'warehouse', 'customers', 'supportAssign.ts'),
    ];
    const used = sources.flatMap((src) => [...src.matchAll(/'(customers\.supportAssign\.[A-Za-z0-9_.]+)'/g)].map((m) => m[1]!));
    expect(used.length).toBeGreaterThan(0);
    for (const key of used) expect(Object.prototype.hasOwnProperty.call(catalogue, key), key).toBe(true);
  });
});
