/**
 * BR-318: assigning a customer support ticket to an admin
 * (`PATCH /v1/admin/customers/{customerId}/support-tickets/{ticketId}/assign`), the `assignedTo`
 * field on every customer ticket shape, and the inbox `assignee` filter. Unit tests, no database:
 *
 *   1. service against a stub repo: who may be assigned, CLOSED refusal, 404 for an unknown or
 *      out-of-scope ticket, the audit row on the transaction, null unassigns, an unchanged assignee
 *      writes nothing, the inbox filter, the `assignedTo` allow-list,
 *   2. repo against a recording executor: the assignment UPDATE, the permission lookup and the
 *      inbox filter SQL are parameterised,
 *   3. routes through the real middleware with a stub service: only SUPER_ADMIN and TOHFA_ADMIN
 *      (`support.ticket.manage_any`) reach the service; body and query validation.
 *
 * The SQL itself is not run against PostgreSQL here.
 */
import { afterAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { errorHandler, notFoundHandler } from '../../http/errorHandler.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { aScope, IDS, newId } from '../../test/factories.js';
import { customersRepo, type CustomersRepo, type InboxTicketRow, type TicketRow } from './customers.repo.js';
import { createCustomersRouter } from './customers.routes.js';
import {
  adminCustomerSupportInboxResponseSchema,
  adminCustomerSupportTicketDetailSchema,
} from './customers.schema.js';
import { createCustomersService, type CustomersService } from './customers.service.js';

// ===========================================================================
// Fixtures
// ===========================================================================
const PERMISSION = 'support.ticket.manage_any';
const OOTY = IDS.warehouseOoty;
const CUSTOMER = '20000000-0000-4000-8000-0000000000a1';
const TICKET = '50000000-0000-4000-8000-0000000000a1';
const ADMIN_A = '30000000-0000-4000-8000-0000000000a1';
const ADMIN_B = '30000000-0000-4000-8000-0000000000b2';

const superAll = (): ResolvedScope => aScope({ permission: PERMISSION });
const tohfaAll = (): ResolvedScope => aScope({ permission: PERMISSION, roleCode: RoleCode.TOHFA_ADMIN, userId: IDS.userTohfaAdmin });

function aTicket(overrides: Partial<TicketRow> = {}): TicketRow {
  return {
    id: TICKET,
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
    ...overrides,
  };
}

function anInboxRow(overrides: Partial<InboxTicketRow> = {}): InboxTicketRow {
  return { ...aTicket(), customerId: CUSTOMER, customerName: 'Lakshmi Narayan', customerCode: 'CUST-0001', ...overrides };
}

/**
 * `findTicket` returns the row as it is before the write on the locked read, and as it is after the
 * write on the re-read, so the response reflects the stored assignee.
 */
function stubRepo(overrides: Partial<CustomersRepo> = {}, after: Partial<TicketRow> = { assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' }): CustomersRepo {
  let written = false;
  const base: Partial<CustomersRepo> = {
    isVisible: vi.fn(async () => true),
    findTicket: vi.fn(async () => (written ? aTicket(after) : aTicket())),
    userHoldsPermission: vi.fn(async () => true),
    updateTicketAssignment: vi.fn(async () => {
      written = true;
      return true;
    }),
    listMessages: vi.fn(async () => []),
    listTickets: vi.fn(async () => ({ rows: [aTicket({ assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' })], hasMore: false })),
    listAllTickets: vi.fn(async () => ({ rows: [anInboxRow()], hasMore: false })),
    farmerIdentityTerms: vi.fn(async () => ({ terms: [], personNames: [] })),
    customerContact: vi.fn(async () => ({ mobile: '+919876543210', email: null })),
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

interface Recorded {
  sql: string;
  values: unknown[];
}

/** Records every statement; answers each with `rows` (one generic row by default, for audit inserts). */
function recordingExecutor(rows: unknown[] = [{ id: newId(), ok: true }]): Executor & { calls: Recorded[] } {
  const calls: Recorded[] = [];
  return {
    calls,
    query: (async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      return { rows, rowCount: rows.length };
    }) as unknown as Executor['query'],
  } as Executor & { calls: Recorded[] };
}

/** A service whose transaction hands out `tx`, distinct from the pool executor `db`. */
function service(repo: CustomersRepo) {
  const db = recordingExecutor();
  const tx = recordingExecutor();
  return { svc: createCustomersService({ repo, db, transaction: async (fn) => fn(tx) }), db, tx };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('expected a rejection');
}

const audits = (e: { calls: Recorded[] }) => e.calls.filter((c) => c.sql.includes('INSERT INTO audit_log'));

// ===========================================================================
// 1. Service
// ===========================================================================
describe('BR-318 assign a customer support ticket: service', () => {
  it('BR-318: SUPER_ADMIN and TOHFA_ADMIN assign a ticket to an eligible admin, inside one transaction, and get the updated detail back', async () => {
    for (const scope of [superAll(), tohfaAll()]) {
      const repo = stubRepo();
      const { svc, tx } = service(repo);
      const res = await svc.assignSupportTicket(scope, CUSTOMER, TICKET, { assignedToUserId: ADMIN_A });
      expect(repo.findTicket).toHaveBeenCalledWith(tx, CUSTOMER, TICKET, true);
      expect(repo.userHoldsPermission).toHaveBeenCalledWith(tx, ADMIN_A, PERMISSION);
      expect(repo.updateTicketAssignment).toHaveBeenCalledWith(tx, CUSTOMER, TICKET, ADMIN_A);
      expect(res.assignedTo).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
      expect(adminCustomerSupportTicketDetailSchema.parse(res)).toEqual(res);
    }
  });

  it('BR-318: a CLOSED ticket cannot be (re)assigned: 409 INVALID_STATE_TRANSITION, nothing written or audited', async () => {
    const repo = stubRepo({ findTicket: vi.fn(async () => aTicket({ status: 'CLOSED' })) });
    const { svc, tx } = service(repo);
    const error = await rejection(svc.assignSupportTicket(superAll(), CUSTOMER, TICKET, { assignedToUserId: ADMIN_A }));
    expect(error.status).toBe(409);
    expect(error.code).toBe('INVALID_STATE_TRANSITION');
    expect(repo.updateTicketAssignment).not.toHaveBeenCalled();
    expect(audits(tx)).toHaveLength(0);
  });

  it('BR-318: an assignee who is not a live admin holding support.ticket.manage_any is 422 VALIDATION_FAILED on the field, nothing written or audited', async () => {
    const repo = stubRepo({ userHoldsPermission: vi.fn(async () => false) });
    const { svc, tx } = service(repo);
    const error = await rejection(svc.assignSupportTicket(superAll(), CUSTOMER, TICKET, { assignedToUserId: ADMIN_B }));
    expect(error.status).toBe(422);
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.errors).toHaveProperty(['body.assignedToUserId']);
    expect(repo.userHoldsPermission).toHaveBeenCalledWith(tx, ADMIN_B, PERMISSION);
    expect(repo.updateTicketAssignment).not.toHaveBeenCalled();
    expect(audits(tx)).toHaveLength(0);
  });

  it('BR-318: an unknown ticket, a ticket of another customer, or a customer outside the scope is 404 (never 403), nothing written', async () => {
    const missing = stubRepo({ findTicket: vi.fn(async () => null) });
    const e1 = await rejection(service(missing).svc.assignSupportTicket(superAll(), CUSTOMER, TICKET, { assignedToUserId: ADMIN_A }));
    expect(e1.status).toBe(404);
    expect(missing.updateTicketAssignment).not.toHaveBeenCalled();

    const hidden = stubRepo({ isVisible: vi.fn(async () => false) });
    const own = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.SUB_WH_ADMIN, warehouseIds: [OOTY], permission: PERMISSION });
    const e2 = await rejection(service(hidden).svc.assignSupportTicket(own, CUSTOMER, TICKET, { assignedToUserId: ADMIN_A }));
    expect(e2.status).toBe(404);
    expect(hidden.isVisible).toHaveBeenCalledWith(expect.anything(), CUSTOMER, { warehouseIds: [OOTY], denyAll: false, masked: true });
    expect(hidden.findTicket).not.toHaveBeenCalled();
    expect(hidden.updateTicketAssignment).not.toHaveBeenCalled();
  });

  it('BR-318: one audit row customer_support_ticket.assign with before / after assignee is written on the SAME transaction as the update, none on the pool', async () => {
    const repo = stubRepo({ findTicket: vi.fn()
      .mockResolvedValueOnce(aTicket({ assignedToUserId: ADMIN_B, assignedToName: 'Old Admin' }))
      .mockResolvedValue(aTicket({ assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' })) });
    const { svc, tx, db } = service(repo);
    await svc.assignSupportTicket(superAll(), CUSTOMER, TICKET, { assignedToUserId: ADMIN_A });
    expect(audits(db)).toHaveLength(0);
    const rows = audits(tx);
    expect(rows).toHaveLength(1);
    const values = rows[0]!.values;
    expect(values).toContain('customer_support_ticket.assign');
    expect(values).toContain('support_ticket');
    expect(values).toContain(TICKET);
    expect(values).toContain(IDS.userSuperAdmin);
    expect(values).toContain(JSON.stringify({ assignedToUserId: ADMIN_B, customerId: CUSTOMER }));
    expect(values).toContain(JSON.stringify({ assignedToUserId: ADMIN_A, customerId: CUSTOMER }));
    expect(values).toContainEqual(['assignedToUserId']);
  });

  it('BR-318: assignedToUserId null unassigns: no permission lookup, the update writes null, the audit records the change', async () => {
    const repo = stubRepo(
      { findTicket: vi.fn().mockResolvedValueOnce(aTicket({ assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' })).mockResolvedValue(aTicket()) },
    );
    const { svc, tx } = service(repo);
    const res = await svc.assignSupportTicket(superAll(), CUSTOMER, TICKET, { assignedToUserId: null });
    expect(repo.userHoldsPermission).not.toHaveBeenCalled();
    expect(repo.updateTicketAssignment).toHaveBeenCalledWith(tx, CUSTOMER, TICKET, null);
    expect(res.assignedTo).toBeNull();
    expect(audits(tx)).toHaveLength(1);
    expect(audits(tx)[0]!.values).toContain(JSON.stringify({ assignedToUserId: null, customerId: CUSTOMER }));
  });

  it('BR-318: assigning the current assignee again changes nothing: no update and no audit row, the same detail is returned (a safe replay)', async () => {
    const repo = stubRepo({ findTicket: vi.fn(async () => aTicket({ assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' })) });
    const { svc, tx } = service(repo);
    const res = await svc.assignSupportTicket(superAll(), CUSTOMER, TICKET, { assignedToUserId: ADMIN_A });
    expect(repo.updateTicketAssignment).not.toHaveBeenCalled();
    expect(audits(tx)).toHaveLength(0);
    expect(res.assignedTo).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
  });

  it('BR-318: the inbox assignee filter: me is the caller, unassigned is null, a uuid is passed as is, absent sends nothing', async () => {
    const me = stubRepo();
    await service(me).svc.listAllSupportTickets(superAll(), { limit: 20, assignee: 'me' });
    expect(me.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ assignedTo: IDS.userSuperAdmin }));

    const none = stubRepo();
    await service(none).svc.listAllSupportTickets(superAll(), { limit: 20, assignee: 'unassigned' });
    expect(none.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ assignedTo: null }));

    const one = stubRepo();
    await service(one).svc.listAllSupportTickets(superAll(), { limit: 20, assignee: ADMIN_B });
    expect(one.listAllTickets).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ assignedTo: ADMIN_B }));

    const all = stubRepo();
    await service(all).svc.listAllSupportTickets(superAll(), { limit: 20 });
    expect((all.listAllTickets as ReturnType<typeof vi.fn>).mock.calls[0]![1]).not.toHaveProperty('assignedTo');
  });

  it('BR-318: assignedTo (id and display name only, or null) is on the inbox row, the per-customer list row and the detail, for an own reader too', async () => {
    const view = (level: typeof ScopeLevel.ALL | typeof ScopeLevel.OWN) =>
      aScope({ level, roleCode: level === ScopeLevel.ALL ? RoleCode.SUPER_ADMIN : RoleCode.SUB_WH_ADMIN, warehouseIds: level === ScopeLevel.ALL ? [] : [OOTY], permission: 'customer.support_history.view' });
    for (const level of [ScopeLevel.ALL, ScopeLevel.OWN] as const) {
      const repo = stubRepo({
        listAllTickets: vi.fn(async () => ({ rows: [anInboxRow({ assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' }), anInboxRow({ id: newId() })], hasMore: false })),
        findTicket: vi.fn(async () => aTicket({ assignedToUserId: ADMIN_A, assignedToName: 'Priya Admin' })),
      });
      const { svc } = service(repo);
      const inbox = await svc.listAllSupportTickets(view(level), { limit: 20 });
      expect(adminCustomerSupportInboxResponseSchema.parse(inbox)).toEqual(inbox);
      expect(inbox.items[0]!.assignedTo).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
      expect(inbox.items[1]!.assignedTo).toBeNull();
      const list = await svc.listSupportTickets(view(level), CUSTOMER, { limit: 20 });
      expect(list.items[0]!.assignedTo).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
      const detail = await svc.getSupportTicket(view(level), CUSTOMER, TICKET);
      expect(detail.assignedTo).toEqual({ id: ADMIN_A, name: 'Priya Admin' });
      expect(Object.keys(detail.assignedTo!).sort()).toEqual(['id', 'name']);
    }
  });
});

// ===========================================================================
// 2. Repo SQL
// ===========================================================================
describe('BR-318 assign a customer support ticket: repo SQL', () => {
  it('BR-318: the assignment update is bound to the ticket AND its customer, sets updated_at, and is parameterised', async () => {
    const db = recordingExecutor();
    await customersRepo.updateTicketAssignment(db, CUSTOMER, TICKET, ADMIN_A);
    const { sql, values } = db.calls[0]!;
    expect(sql).toMatch(/UPDATE support_tickets/);
    expect(sql).toMatch(/assigned_to = \$\d/);
    expect(sql).toMatch(/updated_at = now\(\)/);
    expect(sql).toMatch(/customer_id = \$\d/);
    expect(values).toEqual(expect.arrayContaining([CUSTOMER, TICKET, ADMIN_A]));
    expect(sql).not.toContain(ADMIN_A);
  });

  it('BR-318: the eligibility lookup needs an ACTIVE, live user with a current role granting the code at a scope other than none', async () => {
    const db = recordingExecutor();
    await customersRepo.userHoldsPermission(db, ADMIN_A, PERMISSION);
    const { sql, values } = db.calls[0]!;
    expect(sql).toMatch(/u\.status = 'ACTIVE'/);
    expect(sql).toMatch(/u\.deleted_at IS NULL/);
    expect(sql).toMatch(/valid_to IS NULL OR ur\.valid_to > now\(\)/);
    expect(sql).toMatch(/rp\.scope <> 'none'/);
    expect(values).toEqual([ADMIN_A, PERMISSION]);
  });

  it('BR-318: the inbox assignee filter is IS NULL for unassigned and a parameter for a user; ticket reads carry the assignee name', async () => {
    const access = { warehouseIds: null, denyAll: false, masked: false };
    const unassigned = recordingExecutor([]);
    await customersRepo.listAllTickets(unassigned, { access, limit: 20, assignedTo: null });
    expect(unassigned.calls[0]!.sql).toMatch(/st\.assigned_to IS NULL/);

    const user = recordingExecutor([]);
    await customersRepo.listAllTickets(user, { access, limit: 20, assignedTo: ADMIN_A });
    expect(user.calls[0]!.sql).toMatch(/st\.assigned_to = \$\d+/);
    expect(user.calls[0]!.values).toContain(ADMIN_A);
    expect(user.calls[0]!.sql).not.toContain(ADMIN_A);

    const any = recordingExecutor([]);
    await customersRepo.listAllTickets(any, { access, limit: 20 });
    expect(any.calls[0]!.sql).not.toMatch(/st\.assigned_to IS NULL|st\.assigned_to = \$/);
    expect(any.calls[0]!.sql).toMatch(/assigned_to_name/);
  });
});

// ===========================================================================
// 3. Routes
// ===========================================================================
describe('BR-318 assign a customer support ticket: routes (real middleware, stub service)', async () => {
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
    MAIN_WH_ADMIN: token([{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: OOTY }]),
    TOHFA_ADMIN: token([{ code: RoleCode.TOHFA_ADMIN }]),
    SUPER_ADMIN: token([{ code: RoleCode.SUPER_ADMIN }]),
    FARMER: token([{ code: RoleCode.FARMER }], { farmerId: newId() }),
    FARMER_ADMIN: token([{ code: RoleCode.FARMER_ADMIN, zoneId: newId() }]),
    CUSTOMER: token([{ code: RoleCode.CUSTOMER }], { customerId: newId() }),
  };
  const path = `/v1/admin/customers/${CUSTOMER}/support-tickets/${TICKET}/assign`;

  it('BR-318: 401 without a token; 403 for MAIN_WH_ADMIN, SUB_WH_ADMIN, FARMER_ADMIN, FARMER and CUSTOMER; SUPER and TOHFA reach assignSupportTicket with the manage_any scope', async () => {
    expect((await request(server).patch(path).send({ assignedToUserId: ADMIN_A })).status).toBe(401);
    calls.length = 0;
    for (const role of ['MAIN_WH_ADMIN', 'SUB_WH_ADMIN', 'FARMER_ADMIN', 'FARMER', 'CUSTOMER'] as const) {
      const res = await request(server).patch(path).set('Authorization', tokens[role]).send({ assignedToUserId: ADMIN_A });
      expect(res.status, role).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    expect(calls).toHaveLength(0);
    for (const role of ['SUPER_ADMIN', 'TOHFA_ADMIN'] as const) {
      expect((await request(server).patch(path).set('Authorization', tokens[role]).send({ assignedToUserId: ADMIN_A })).status, role).toBe(200);
    }
    expect(calls.map((c) => c.name)).toEqual(['assignSupportTicket', 'assignSupportTicket']);
    expect(calls[0]!.args[0]).toMatchObject({ level: ScopeLevel.ALL, permission: PERMISSION });
    expect(calls[0]!.args.slice(1)).toEqual([CUSTOMER, TICKET, { assignedToUserId: ADMIN_A }]);
  });

  it('BR-318: the body is strict: assignedToUserId is required, a uuid or null; anything else is 422', async () => {
    calls.length = 0;
    expect((await request(server).patch(path).set('Authorization', tokens.SUPER_ADMIN).send({ assignedToUserId: null })).status).toBe(200);
    expect(calls[0]!.args[3]).toEqual({ assignedToUserId: null });
    for (const body of [{}, { assignedToUserId: 'someone' }, { assignedToUserId: ADMIN_A, status: 'CLOSED' }, { assignedToUserId: '' }]) {
      const res = await request(server).patch(path).set('Authorization', tokens.SUPER_ADMIN).send(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
    }
    const badId = await request(server).patch(`/v1/admin/customers/not-a-uuid/support-tickets/${TICKET}/assign`).set('Authorization', tokens.SUPER_ADMIN).send({ assignedToUserId: null });
    expect(badId.status).toBe(422);
  });

  it('BR-318: the inbox accepts assignee=me | unassigned | a uuid, and nothing else', async () => {
    const inbox = '/v1/admin/customers/support-tickets';
    for (const assignee of ['me', 'unassigned', ADMIN_A]) {
      calls.length = 0;
      const res = await request(server).get(inbox).query({ assignee }).set('Authorization', tokens.SUB_WH_ADMIN);
      expect(res.status, assignee).toBe(200);
      expect(calls[0]!.args[1]).toEqual({ assignee, limit: 20 });
    }
    for (const assignee of ['ME', 'nobody', '', 'all']) {
      const res = await request(server).get(inbox).query({ assignee }).set('Authorization', tokens.SUPER_ADMIN);
      expect(res.status, assignee).toBe(422);
    }
  });
});
