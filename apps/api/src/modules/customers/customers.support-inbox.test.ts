/**
 * BR-317: the central customer support inbox (`GET /v1/admin/customers/support-tickets`).
 * Unit tests, no database:
 *
 *   1. service against a stub repo: who sees what (scope `all` vs BR-91 `own`), BR-97 stripping
 *      per customer, the status filter, paging, the strict allow-list shape,
 *   2. repo against a recording executor: the BR-91 predicate is in the SQL for `own` and absent
 *      for `all`; only customer tickets (never farmer tickets in the same table); newest first,
 *   3. routes through the real middleware with a stub service: the permission matrix (FARMER_ADMIN
 *      403) and that the path is not captured by `/:customerId`.
 *
 * The PostgreSQL behaviour of the BR-91 predicate itself is exercised by customers.db.test.ts.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { errorHandler, notFoundHandler } from '../../http/errorHandler.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import { decodeTimeKey, REDACTED } from './customers.policy.js';
import { customersRepo, type CustomersRepo, type InboxTicketRow, type MessageRow } from './customers.repo.js';
import { createCustomersRouter } from './customers.routes.js';
import { adminCustomerSupportInboxResponseSchema } from './customers.schema.js';
import { createCustomersService, type CustomersService } from './customers.service.js';

// ===========================================================================
// Fixtures
// ===========================================================================
const OOTY = IDS.warehouseOoty;
const COONOOR = IDS.warehouseCoonoor;
const PERMISSION = 'customer.support_history.view';
const CUSTOMER_A = '20000000-0000-4000-8000-0000000000a1';
const CUSTOMER_B = '20000000-0000-4000-8000-0000000000b2';
const TICKET_A = '50000000-0000-4000-8000-0000000000a1';
const TICKET_B = '50000000-0000-4000-8000-0000000000b2';
const MOBILE_A = '+919876543210';

const superAll = (): ResolvedScope => aScope({ permission: PERMISSION });
const tohfaAll = (): ResolvedScope => aScope({ permission: PERMISSION, roleCode: RoleCode.TOHFA_ADMIN });
const subOoty = (): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [OOTY], permission: PERMISSION, userId: IDS.userSubWhAdmin });
const mainCoonoor = (): ResolvedScope =>
  aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.MAIN_WH_ADMIN, warehouseIds: [COONOOR], permission: PERMISSION });
/** A scope no warehouse confinement can apply to: must fail closed (customerAccess -> denyAll). */
const farmerOwned = (): ResolvedScope => aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: PERMISSION });

function anInboxRow(overrides: Partial<InboxTicketRow> = {}): InboxTicketRow {
  return {
    id: TICKET_A,
    ticketNumber: 'TKT-2026-00001',
    orderId: null,
    category: 'QUALITY',
    subject: 'Carrots were soft',
    description: 'The carrots were soft.',
    status: 'OPEN',
    priority: 'NORMAL',
    assignedToUserId: null,
    assignedToName: null,
    resolvedAt: null,
    createdAt: '2026-09-02T10:00:00.000Z',
    updatedAt: '2026-09-02T10:00:00.000Z',
    cursorTs: '2026-09-02T10:00:00.000000Z',
    customerId: CUSTOMER_A,
    customerName: 'Lakshmi Narayan',
    customerCode: 'CUST-0001',
    ...overrides,
  };
}

function aMessage(overrides: Partial<MessageRow> = {}): MessageRow {
  return {
    id: newId(),
    ticketId: TICKET_A,
    senderUserId: newId(),
    senderRole: 'CUSTOMER',
    body: 'Please help',
    isInternal: false,
    attachmentKey: null,
    createdAt: '2026-09-02T10:05:00.000Z',
    ...overrides,
  };
}

/** Only the methods the inbox reads; anything else throws so an unexpected read is visible. */
function stubRepo(overrides: Partial<CustomersRepo> = {}): CustomersRepo {
  const base: Partial<CustomersRepo> = {
    listAllTickets: vi.fn(async () => ({ rows: [anInboxRow()], hasMore: false })),
    listMessages: vi.fn(async () => []),
    farmerIdentityTerms: vi.fn(async () => ({ terms: ['Green Valley Farm'], personNames: ['Ramesh Kumar'] })),
    customerContact: vi.fn(async () => ({ mobile: MOBILE_A, email: 'lakshmi@example.com' })),
    ...overrides,
  };
  return new Proxy(base as CustomersRepo, {
    get: (target, name: string) => {
      const value = (target as unknown as Record<string, unknown>)[name];
      if (value === undefined) throw new Error(`unexpected repo call: ${name}`);
      return value;
    },
  });
}

function service(repo: CustomersRepo): CustomersService {
  const db = { query: vi.fn() } as unknown as Executor;
  return createCustomersService({ repo, db, transaction: async (fn) => fn(db) });
}

const FARMER_KEYS = ['farmerId', 'farmer_id', 'farmerName', 'farmName', 'farmId', 'village', 'gps', 'lat', 'lng', 'fmb', 'batchId', 'batchCode'];
const CONTACT_KEYS = ['mobile', 'email', 'phone', 'mobileMasked', 'address'];

function allKeys(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => allKeys(v, into));
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      into.add(k);
      allKeys(v, into);
    }
  }
  return into;
}

// ===========================================================================
// 1. Service
// ===========================================================================
describe('BR-317 customer support inbox: service', () => {
  it('BR-317a: SUPER_ADMIN and TOHFA_ADMIN (scope all) list every customer\'s tickets: the repo gets no warehouse confinement and nothing is redacted', async () => {
    for (const scope of [superAll(), tohfaAll()]) {
      const repo = stubRepo({
        listAllTickets: vi.fn(async () => ({
          rows: [anInboxRow({ subject: 'Ramesh Kumar carrots' }), anInboxRow({ id: TICKET_B, customerId: CUSTOMER_B, customerName: 'Arun', customerCode: 'CUST-0002' })],
          hasMore: false,
        })),
      });
      const res = await service(repo).listAllSupportTickets(scope, { limit: 20 });
      expect(repo.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        access: { warehouseIds: null, denyAll: false, masked: false },
        limit: 20,
      }));
      expect(res.items.map((i) => [i.ticketNumber, i.customerId, i.customerName])).toEqual([
        ['TKT-2026-00001', CUSTOMER_A, 'Lakshmi Narayan'],
        ['TKT-2026-00001', CUSTOMER_B, 'Arun'],
      ]);
      expect(res.items[0]!.subject).toBe('Ramesh Kumar carrots');
      expect(repo.farmerIdentityTerms).not.toHaveBeenCalled();
    }
  });

  it('BR-317b: SUB_WH_ADMIN and MAIN_WH_ADMIN (scope own) pass their own warehouse ids to the repo, which applies the BR-91 predicate', async () => {
    for (const [scope, wh] of [[subOoty(), OOTY], [mainCoonoor(), COONOOR]] as const) {
      const repo = stubRepo();
      await service(repo).listAllSupportTickets(scope, { limit: 20 });
      expect(repo.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
        access: { warehouseIds: [wh], denyAll: false, masked: true },
      }));
    }
  });

  it('BR-317c: a scope that cannot be confined to a warehouse fails closed with an empty page (never 403) and reads nothing', async () => {
    const repo = stubRepo();
    const res = await service(repo).listAllSupportTickets(farmerOwned(), { limit: 20 });
    expect(res).toEqual({ items: [], page: { nextCursor: null, hasMore: false } });
    expect(repo.listAllTickets).not.toHaveBeenCalled();
  });

  it('BR-317d: for an own actor each row is redacted with ITS customer\'s farmer identity and contact (BR-97, BR-92a); internal notes naming a farmer are not counted', async () => {
    const internalNamingFarmer = aMessage({ isInternal: true, senderRole: 'SUPER_ADMIN', body: 'Batch came from Ramesh Kumar.' });
    const plain = aMessage({ body: 'call me on 9876543210' });
    const otherCustomers = aMessage({ ticketId: TICKET_B, body: 'hello' });
    const farmerIdentityTerms = vi.fn(async (_db: Executor, customerId: string) =>
      customerId === CUSTOMER_A
        ? { terms: ['Green Valley Farm'], personNames: ['Ramesh Kumar'] }
        : { terms: ['Blue Hill Estate'], personNames: ['Selvi'] },
    );
    const repo = stubRepo({
      listAllTickets: vi.fn(async () => ({
        rows: [
          anInboxRow({ subject: 'Green Valley Farm carrots', orderId: '60000000-0000-4000-8000-000000000001' }),
          anInboxRow({ id: TICKET_B, customerId: CUSTOMER_B, customerName: 'Arun', subject: 'Blue Hill Estate beans' }),
        ],
        hasMore: false,
      })),
      listMessages: vi.fn(async () => [plain, internalNamingFarmer, otherCustomers]),
      farmerIdentityTerms,
    });
    const res = await service(repo).listAllSupportTickets(subOoty(), { limit: 20 });
    expect(res.items[0]!.subject).toBe(`${REDACTED} carrots`);
    expect(res.items[1]!.subject).toBe(`${REDACTED} beans`);
    expect(res.items[0]!.messageCount).toBe(1);
    expect(res.items[1]!.messageCount).toBe(1);
    // One identity lookup per customer on the page, with that customer's own order ids.
    expect(farmerIdentityTerms).toHaveBeenCalledTimes(2);
    expect(farmerIdentityTerms).toHaveBeenCalledWith(expect.anything(), CUSTOMER_A, ['60000000-0000-4000-8000-000000000001']);
    expect(farmerIdentityTerms).toHaveBeenCalledWith(expect.anything(), CUSTOMER_B, []);
    expect(JSON.stringify(res)).not.toMatch(/Ramesh|Green Valley|Blue Hill/i);
  });

  it('BR-317e: the status filter speaks the API vocabulary: IN_PROGRESS reaches the repo as the stored INVESTIGATING and is returned as IN_PROGRESS', async () => {
    const repo = stubRepo({ listAllTickets: vi.fn(async () => ({ rows: [anInboxRow({ status: 'INVESTIGATING' })], hasMore: false })) });
    const res = await service(repo).listAllSupportTickets(superAll(), { limit: 20, status: 'IN_PROGRESS' });
    expect(repo.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'INVESTIGATING' }));
    expect(res.items[0]!.status).toBe('IN_PROGRESS');
    const open = stubRepo();
    await service(open).listAllSupportTickets(superAll(), { limit: 20, status: 'OPEN' });
    expect(open.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ status: 'OPEN' }));
    const none = stubRepo();
    await service(none).listAllSupportTickets(superAll(), { limit: 20 });
    expect((none.listAllTickets as ReturnType<typeof vi.fn>).mock.calls[0]![1]).not.toHaveProperty('status');
  });

  it('BR-317f: pages newest first with the opaque time keyset; the cursor round-trips to the repo', async () => {
    const last = anInboxRow({ id: TICKET_B, cursorTs: '2026-09-01T09:00:00.000000Z' });
    const repo = stubRepo({ listAllTickets: vi.fn(async () => ({ rows: [anInboxRow(), last], hasMore: true })) });
    const res = await service(repo).listAllSupportTickets(superAll(), { limit: 2 });
    expect(res.page.hasMore).toBe(true);
    expect(decodeTimeKey(res.page.nextCursor!)).toEqual({ ts: last.cursorTs, id: TICKET_B });
    const next = stubRepo();
    await service(next).listAllSupportTickets(superAll(), { limit: 2, cursor: res.page.nextCursor! });
    expect(next.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ after: { ts: last.cursorTs, id: TICKET_B } }));
  });

  it('BR-317g: the row is a strict allow-list: ticket fields plus customer id, name and code; no farmer and no contact key at any depth', async () => {
    const res = await service(stubRepo()).listAllSupportTickets(subOoty(), { limit: 20 });
    expect(adminCustomerSupportInboxResponseSchema.parse(res)).toEqual(res);
    expect(Object.keys(res.items[0]!).sort()).toEqual(
      ['assignedTo', 'categoryCode', 'createdAt', 'customerCode', 'customerId', 'customerName', 'id', 'messageCount', 'priority', 'resolvedAt', 'status', 'subject', 'ticketNumber', 'updatedAt'].sort(),
    );
    const keys = allKeys(res);
    for (const k of [...FARMER_KEYS, ...CONTACT_KEYS]) expect(keys.has(k), k).toBe(false);
  });
});

// ===========================================================================
// 2. Repo SQL
// ===========================================================================
function recordingExecutor(): Executor & { calls: Array<{ sql: string; values: unknown[] }> } {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  return {
    calls,
    query: (async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      return { rows: [], rowCount: 0 };
    }) as unknown as Executor['query'],
  } as Executor & { calls: Array<{ sql: string; values: unknown[] }> };
}

describe('BR-317 customer support inbox: repo SQL', () => {
  it('BR-317h: for own access the BR-91 predicate (order, top-up or preferred warehouse) is in the WHERE with the warehouse ids as a parameter', async () => {
    const db = recordingExecutor();
    await customersRepo.listAllTickets(db, { access: { warehouseIds: [OOTY], denyAll: false, masked: true }, limit: 20 });
    const { sql, values } = db.calls[0]!;
    expect(sql).toMatch(/preferred_warehouse_id = ANY\(\$\d+::uuid\[\]\)/);
    expect(sql).toMatch(/FROM orders vo/);
    expect(sql).toMatch(/FROM topups vt/);
    expect(values).toContainEqual([OOTY]);
    expect(sql).toMatch(/JOIN customers c ON c\.id = st\.customer_id/);
    expect(sql).toMatch(/ORDER BY st\.created_at DESC, st\.id DESC/);
    expect(values).toContain(21); // limit + 1 for hasMore
  });

  it('BR-317i: for all access there is no warehouse predicate; denyAll is FALSE; a status and a keyset are parameters, never inlined', async () => {
    const all = recordingExecutor();
    await customersRepo.listAllTickets(all, { access: { warehouseIds: null, denyAll: false, masked: false }, limit: 20 });
    expect(all.calls[0]!.sql).not.toMatch(/preferred_warehouse_id|FROM orders vo|FROM topups vt/);

    const deny = recordingExecutor();
    await customersRepo.listAllTickets(deny, { access: { warehouseIds: null, denyAll: true, masked: true }, limit: 20 });
    expect(deny.calls[0]!.sql).toMatch(/AND FALSE/);

    const filtered = recordingExecutor();
    const after = { ts: '2026-09-01T09:00:00.000000Z', id: TICKET_B };
    await customersRepo.listAllTickets(filtered, { access: { warehouseIds: null, denyAll: false, masked: false }, status: 'INVESTIGATING', after, limit: 5 });
    const { sql, values } = filtered.calls[0]!;
    expect(sql).toMatch(/st\.status = \$\d+/);
    expect(sql).not.toMatch(/INVESTIGATING/);
    expect(values).toEqual(expect.arrayContaining(['INVESTIGATING', after.ts, after.id, 6]));
  });
});

// ===========================================================================
// 3. Routes
// ===========================================================================
describe('BR-317 customer support inbox: routes (real middleware, stub service)', async () => {
  const { signAccessToken } = await import('../../auth/jwt.js');
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const stub = new Proxy({} as CustomersService, {
    get: (_t, name: string) => async (...args: unknown[]) => {
      calls.push({ name, args });
      return { items: [], page: { nextCursor: null, hasMore: false } };
    },
  });
  const app = express();
  app.use(express.json());
  app.use('/v1/admin/customers', createCustomersRouter(stub));
  app.use(notFoundHandler);
  app.use(errorHandler);
  const server = app.listen(0);
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const token = (roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>, extra: Partial<{ farmerId: string; customerId: string }> = {}) =>
    `Bearer ${signAccessToken({ sub: newId(), roles, farmerId: null, customerId: null, ...extra })}`;
  const tokens = {
    SUB_WH_ADMIN: token([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: OOTY }]),
    MAIN_WH_ADMIN: token([{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: COONOOR }]),
    TOHFA_ADMIN: token([{ code: RoleCode.TOHFA_ADMIN }]),
    SUPER_ADMIN: token([{ code: RoleCode.SUPER_ADMIN }]),
    FARMER: token([{ code: RoleCode.FARMER }], { farmerId: newId() }),
    FARMER_ADMIN: token([{ code: RoleCode.FARMER_ADMIN, zoneId: newId() }]),
    CUSTOMER: token([{ code: RoleCode.CUSTOMER }], { customerId: newId() }),
  };
  const path = '/v1/admin/customers/support-tickets';

  it('BR-317j: 401 without a token; 403 for FARMER_ADMIN, FARMER and CUSTOMER; 200 for SUPER, TOHFA, MAIN and SUB, reaching listAllSupportTickets (not the per-customer route)', async () => {
    expect((await request(server).get(path)).status).toBe(401);
    for (const role of ['FARMER_ADMIN', 'FARMER', 'CUSTOMER'] as const) {
      const res = await request(server).get(path).set('Authorization', tokens[role]);
      expect(res.status, role).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    calls.length = 0;
    for (const role of ['SUPER_ADMIN', 'TOHFA_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN'] as const) {
      expect((await request(server).get(path).set('Authorization', tokens[role])).status, role).toBe(200);
    }
    expect(calls.map((c) => c.name)).toEqual(Array(4).fill('listAllSupportTickets'));
  });

  it('BR-317k: the warehouse admin\'s resolved scope reaches the service as own with its warehouse; super admin as all', async () => {
    calls.length = 0;
    await request(server).get(path).set('Authorization', tokens.SUB_WH_ADMIN);
    await request(server).get(path).set('Authorization', tokens.SUPER_ADMIN);
    const [sub, sup] = calls.map((c) => c.args[0] as ResolvedScope);
    expect(sub).toMatchObject({ level: ScopeLevel.OWN, warehouseIds: [OOTY], permission: PERMISSION });
    expect(sup).toMatchObject({ level: ScopeLevel.ALL, permission: PERMISSION });
  });

  it('BR-317l: status accepts the API vocabulary only; limit is bounded; unknown query keys are 422', async () => {
    calls.length = 0;
    const ok = await request(server).get(path).query({ status: 'IN_PROGRESS', limit: 5 }).set('Authorization', tokens.SUPER_ADMIN);
    expect(ok.status).toBe(200);
    expect(calls[0]!.args[1]).toEqual({ status: 'IN_PROGRESS', limit: 5 });
    for (const query of [{ status: 'INVESTIGATING' }, { status: 'open' }, { limit: 0 }, { limit: 101 }, { warehouseId: OOTY }]) {
      const res = await request(server).get(path).query(query).set('Authorization', tokens.SUPER_ADMIN);
      expect(res.status, JSON.stringify(query)).toBe(422);
    }
  });
});

