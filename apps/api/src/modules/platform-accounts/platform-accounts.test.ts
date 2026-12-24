/**
 * BR-331: TOHFA platform bank accounts (`GET/POST /v1/admin/platform-accounts`,
 * `PATCH /v1/admin/platform-accounts/{id}`), ported from origin/Dev
 * `apps/api/src/modules/platform-accounts/platform-accounts.ts`. Unit tests, no database:
 *
 *   1. strict request bodies (as docs/openapi.yaml),
 *   2. the service against a fake repo and one recording transaction client: the full account
 *      number never leaves the request (last 4 + hash stored, `****1234` returned and audited),
 *      at most one primary account, the audit row on the SAME client as the write,
 *   3. the routes through the real middleware with a stub service: only SUPER_ADMIN
 *      (`system.config.manage`) reaches the service.
 */
import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type * as PoolModule from '../../db/pool.js';
import { errorHandler, notFoundHandler } from '../../http/errorHandler.js';
import { aScope, newId } from '../../test/factories.js';
import type { PlatformAccountRow, PlatformAccountsRepo } from './platform-accounts.repo.js';
import { createPlatformAccountsRouter } from './platform-accounts.routes.js';
import { createPlatformAccountBody, updatePlatformAccountBody } from './platform-accounts.schema.js';
import { createPlatformAccountsService, type PlatformAccountsService } from './platform-accounts.service.js';

const capture = vi.hoisted(() => ({
  transactions: 0,
  clients: [] as unknown[],
  queries: [] as Array<{ sql: string; params: unknown[] }>,
}));

vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PoolModule>();
  return {
    ...actual,
    withTransaction: async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => {
      capture.transactions += 1;
      const tx = {
        query: async (sql: string, params: unknown[] = []) => {
          capture.queries.push({ sql, params });
          return { rows: [{ id: '90000000-0000-4000-8000-0000000000aa' }], rowCount: 1 };
        },
      };
      capture.clients.push(tx);
      return fn(tx as unknown as PoolClient);
    },
  };
});

const PERMISSION = 'system.config.manage';
const ACCOUNT = '40000000-0000-4000-8000-0000000000a1';
const OTHER = '40000000-0000-4000-8000-0000000000b2';
const FULL_NUMBER = '50100012345678';
const SCOPE = aScope({ permission: PERMISSION, roleCode: RoleCode.SUPER_ADMIN });

function aRow(id: string, overrides: Partial<PlatformAccountRow> = {}): PlatformAccountRow {
  return {
    id,
    accountName: 'TOHFA Farming Pvt Ltd',
    bankName: 'HDFC Bank',
    accountNumberLast4: '5678',
    ifscCode: 'HDFC0001234',
    branch: null,
    accountType: 'CURRENT',
    purpose: 'GENERAL',
    isPrimary: false,
    isActive: true,
    createdBy: SCOPE.userId,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: null,
    ...overrides,
  };
}

/** A repo whose rows live in a map; every call records the executor it was given, in order. */
function fakeRepo(rows: Record<string, PlatformAccountRow>) {
  const executors: unknown[] = [];
  const order: string[] = [];
  const repo = {
    list: vi.fn(async () => Object.values(rows)),
    findByIdForUpdate: vi.fn(async (db: unknown, id: string) => {
      executors.push(db);
      order.push('find');
      return rows[id] ?? null;
    }),
    clearPrimary: vi.fn(async (db: unknown, _exceptId: string | null) => {
      executors.push(db);
      order.push('clearPrimary');
      for (const r of Object.values(rows)) if (r.id !== _exceptId) r.isPrimary = false;
    }),
    insert: vi.fn(async (db: unknown, data: Record<string, unknown>) => {
      executors.push(db);
      order.push('insert');
      const row = aRow(ACCOUNT, {
        accountName: data['accountName'] as string,
        bankName: data['bankName'] as string,
        accountNumberLast4: data['accountNumberLast4'] as string,
        ifscCode: data['ifscCode'] as string,
        branch: (data['branch'] as string | null) ?? null,
        accountType: data['accountType'] as string,
        purpose: data['purpose'] as string,
        isPrimary: data['isPrimary'] as boolean,
      });
      rows[row.id] = row;
      return row;
    }),
    update: vi.fn(async (db: unknown, id: string, patch: { isActive?: boolean; isPrimary?: boolean; purpose?: string }) => {
      executors.push(db);
      order.push('update');
      const current = rows[id]!;
      const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
      rows[id] = { ...current, ...defined, updatedAt: new Date('2026-12-02T00:00:00Z') };
      return rows[id]!;
    }),
  };
  return { repo: repo as unknown as PlatformAccountsRepo & typeof repo, executors, order };
}

const auditInserts = () => capture.queries.filter((q) => q.sql.includes('INSERT INTO audit_log'));

beforeEach(() => {
  capture.transactions = 0;
  capture.clients = [];
  capture.queries = [];
});

const validCreate = {
  accountName: 'TOHFA Farming Pvt Ltd',
  bankName: 'HDFC Bank',
  accountNumber: FULL_NUMBER,
  ifscCode: 'hdfc0001234',
};

// ===========================================================================
// 1. Request bodies
// ===========================================================================
describe('BR-331: platform bank account request bodies (.strict(), as docs/openapi.yaml)', () => {
  it('BR-331: create upper-cases the IFSC and defaults accountType CURRENT, purpose GENERAL, isPrimary false', () => {
    const parsed = createPlatformAccountBody.parse(validCreate);
    expect(parsed).toMatchObject({ ifscCode: 'HDFC0001234', accountType: 'CURRENT', purpose: 'GENERAL', isPrimary: false });
  });

  it('BR-331: the account number is 6-22 digits and the IFSC matches ^[A-Z]{4}0[A-Z0-9]{6}$', () => {
    for (const accountNumber of ['12345', '1'.repeat(23), '12345a789', '']) {
      expect(createPlatformAccountBody.safeParse({ ...validCreate, accountNumber }).success, accountNumber).toBe(false);
    }
    for (const ifscCode of ['HDFC1001234', 'HDF00001234', 'HDFC000123', '']) {
      expect(createPlatformAccountBody.safeParse({ ...validCreate, ifscCode }).success, ifscCode).toBe(false);
    }
    expect(createPlatformAccountBody.safeParse({ ...validCreate, accountNumber: '123456' }).success).toBe(true);
  });

  it('BR-331: create refuses an unknown key, a missing name and an unknown type or purpose', () => {
    expect(createPlatformAccountBody.safeParse({ ...validCreate, isActive: false }).success).toBe(false);
    expect(createPlatformAccountBody.safeParse({ ...validCreate, accountName: 'X' }).success).toBe(false);
    expect(createPlatformAccountBody.safeParse({ ...validCreate, accountType: 'NRO' }).success).toBe(false);
    expect(createPlatformAccountBody.safeParse({ ...validCreate, purpose: 'REFUNDS' }).success).toBe(false);
  });

  it('BR-331: PATCH changes only isActive, isPrimary and purpose; an empty body or a bank detail is refused', () => {
    expect(updatePlatformAccountBody.safeParse({}).success).toBe(false);
    expect(updatePlatformAccountBody.safeParse({ accountNumber: FULL_NUMBER }).success).toBe(false);
    expect(updatePlatformAccountBody.safeParse({ bankName: 'SBI' }).success).toBe(false);
    expect(updatePlatformAccountBody.safeParse({ isActive: false }).success).toBe(true);
    expect(updatePlatformAccountBody.safeParse({ isPrimary: true, purpose: 'PAYOUTS' }).success).toBe(true);
  });
});

// ===========================================================================
// 2. Service
// ===========================================================================
describe('BR-331: create a platform bank account', () => {
  it('BR-331: stores only the last 4 digits and a SHA-256 hash; the response and the audit row carry ****last4, never the full number', async () => {
    const { repo } = fakeRepo({});
    const created = await createPlatformAccountsService(repo).create(SCOPE, createPlatformAccountBody.parse(validCreate));

    expect(created.accountNumberMasked).toBe('****5678');
    expect(JSON.stringify(created)).not.toContain(FULL_NUMBER);
    const inserted = repo.insert.mock.calls[0]![1] as unknown as Record<string, unknown>;
    expect(inserted['accountNumberLast4']).toBe('5678');
    expect(inserted['accountNumberHash']).toBe(crypto.createHash('sha256').update(FULL_NUMBER).digest('hex'));
    expect(JSON.stringify(inserted)).not.toContain(`"${FULL_NUMBER}"`);
    expect(JSON.stringify(capture.queries)).not.toContain(FULL_NUMBER);
  });

  it('BR-331: one transaction; the insert and the audit row use the SAME client', async () => {
    const { repo, executors } = fakeRepo({});
    await createPlatformAccountsService(repo).create(SCOPE, createPlatformAccountBody.parse(validCreate));

    expect(capture.transactions).toBe(1);
    expect(new Set(executors)).toEqual(new Set([capture.clients[0]]));
    const audits = auditInserts();
    expect(audits).toHaveLength(1);
    expect(audits[0]!.params).toContain(PERMISSION);
    expect(audits[0]!.params).toContain('platform_bank_account');
    expect(JSON.parse(audits[0]!.params[9] as string)).toMatchObject({ accountNumberMasked: '****5678', isPrimary: false });
  });

  it('BR-331: creating a primary account first demotes every other primary, in the same transaction', async () => {
    const rows = { [OTHER]: aRow(OTHER, { isPrimary: true }) };
    const { repo, order } = fakeRepo(rows);
    const created = await createPlatformAccountsService(repo).create(
      SCOPE,
      createPlatformAccountBody.parse({ ...validCreate, isPrimary: true }),
    );
    expect(order).toEqual(['clearPrimary', 'insert']);
    expect(repo.clearPrimary).toHaveBeenCalledWith(capture.clients[0], null);
    expect(created.isPrimary).toBe(true);
    expect(rows[OTHER]!.isPrimary).toBe(false);
  });

  it('BR-331: a non-primary create leaves the current primary alone', async () => {
    const { repo } = fakeRepo({ [OTHER]: aRow(OTHER, { isPrimary: true }) });
    await createPlatformAccountsService(repo).create(SCOPE, createPlatformAccountBody.parse(validCreate));
    expect(repo.clearPrimary).not.toHaveBeenCalled();
  });
});

describe('BR-331: set primary, change purpose, remove (deactivate)', () => {
  it('BR-331: an unknown account is 404 and nothing is written or audited', async () => {
    const { repo } = fakeRepo({});
    await expect(createPlatformAccountsService(repo).update(SCOPE, ACCOUNT, { isActive: false })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(repo.update).not.toHaveBeenCalled();
    expect(auditInserts()).toHaveLength(0);
  });

  it('BR-331: making an account primary locks it, demotes every other primary, then updates, all on one client', async () => {
    const rows = { [ACCOUNT]: aRow(ACCOUNT), [OTHER]: aRow(OTHER, { isPrimary: true }) };
    const { repo, order, executors } = fakeRepo(rows);
    const updated = await createPlatformAccountsService(repo).update(SCOPE, ACCOUNT, { isPrimary: true });

    expect(order).toEqual(['find', 'clearPrimary', 'update']);
    expect(repo.clearPrimary).toHaveBeenCalledWith(capture.clients[0], ACCOUNT);
    expect(updated.isPrimary).toBe(true);
    expect(rows[OTHER]!.isPrimary).toBe(false);
    expect(capture.transactions).toBe(1);
    expect(new Set(executors)).toEqual(new Set([capture.clients[0]]));
  });

  it('BR-331: remove is isActive=false; it demotes no one and audits before/after on the same client', async () => {
    const { repo } = fakeRepo({ [ACCOUNT]: aRow(ACCOUNT) });
    const updated = await createPlatformAccountsService(repo).update(SCOPE, ACCOUNT, { isActive: false });

    expect(updated.isActive).toBe(false);
    expect(updated.accountNumberMasked).toBe('****5678');
    expect(repo.clearPrimary).not.toHaveBeenCalled();
    const audits = auditInserts();
    expect(audits).toHaveLength(1);
    expect(capture.clients).toHaveLength(1);
    expect(JSON.parse(audits[0]!.params[8] as string)).toEqual({ isActive: true, isPrimary: false, purpose: 'GENERAL' });
    expect(JSON.parse(audits[0]!.params[9] as string)).toEqual({ isActive: false, isPrimary: false, purpose: 'GENERAL' });
  });

  it('BR-331: list returns every account (inactive included) masked, primary first as the repo orders it', async () => {
    const { repo } = fakeRepo({ [ACCOUNT]: aRow(ACCOUNT, { isPrimary: true }), [OTHER]: aRow(OTHER, { isActive: false }) });
    const list = await createPlatformAccountsService(repo).list();
    expect(list.items.map((i) => [i.id, i.accountNumberMasked, i.isActive])).toEqual([
      [ACCOUNT, '****5678', true],
      [OTHER, '****5678', false],
    ]);
    expect(Object.keys(list.items[0]!)).not.toContain('accountNumberHash');
  });
});

// ===========================================================================
// 3. Routes
// ===========================================================================
describe('BR-331: platform account routes (real middleware, stub service)', async () => {
  const { signAccessToken } = await import('../../auth/jwt.js');
  const calls: Array<{ name: string; args: unknown[] }> = [];
  const stub = new Proxy({} as PlatformAccountsService, {
    get: (_t, name: string) => async (...args: unknown[]) => {
      calls.push({ name, args });
      return name === 'list' ? { items: [] } : { id: ACCOUNT };
    },
  });
  const app = express();
  app.use(express.json());
  app.use('/v1/admin/platform-accounts', createPlatformAccountsRouter(stub));
  app.use(notFoundHandler);
  app.use(errorHandler);
  const server = app.listen(0);
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const token = (roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>, extra: Partial<{ farmerId: string; customerId: string }> = {}) =>
    `Bearer ${signAccessToken({ sub: newId(), roles, farmerId: null, customerId: null, ...extra })}`;
  const tokens = {
    SUPER_ADMIN: token([{ code: RoleCode.SUPER_ADMIN }]),
    TOHFA_ADMIN: token([{ code: RoleCode.TOHFA_ADMIN }]),
    FARMER_ADMIN: token([{ code: RoleCode.FARMER_ADMIN, zoneId: newId() }]),
    MAIN_WH_ADMIN: token([{ code: RoleCode.MAIN_WH_ADMIN, warehouseId: newId() }]),
    SUB_WH_ADMIN: token([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: newId() }]),
    FARMER: token([{ code: RoleCode.FARMER }], { farmerId: newId() }),
    CUSTOMER: token([{ code: RoleCode.CUSTOMER }], { customerId: newId() }),
  };
  const base = '/v1/admin/platform-accounts';
  const NON_SA = ['TOHFA_ADMIN', 'FARMER_ADMIN', 'MAIN_WH_ADMIN', 'SUB_WH_ADMIN', 'FARMER', 'CUSTOMER'] as const;

  it('BR-331: 401 without a token on all three routes', async () => {
    expect((await request(server).get(base)).status).toBe(401);
    expect((await request(server).post(base).send(validCreate)).status).toBe(401);
    expect((await request(server).patch(`${base}/${ACCOUNT}`).send({ isActive: false })).status).toBe(401);
  });

  it('BR-331: every role but SUPER_ADMIN is 403 and never reaches the service', async () => {
    calls.length = 0;
    for (const role of NON_SA) {
      const get = await request(server).get(base).set('Authorization', tokens[role]);
      const post = await request(server).post(base).set('Authorization', tokens[role]).send(validCreate);
      const patch = await request(server).patch(`${base}/${ACCOUNT}`).set('Authorization', tokens[role]).send({ isActive: false });
      expect([get.status, post.status, patch.status], role).toEqual([403, 403, 403]);
      expect(get.body.code).toBe('FORBIDDEN');
    }
    expect(calls).toHaveLength(0);
  });

  it('BR-331: SUPER_ADMIN lists (200), creates (201) and updates (200) with the system.config.manage scope', async () => {
    calls.length = 0;
    expect((await request(server).get(base).set('Authorization', tokens.SUPER_ADMIN)).status).toBe(200);
    expect((await request(server).post(base).set('Authorization', tokens.SUPER_ADMIN).send(validCreate)).status).toBe(201);
    expect((await request(server).patch(`${base}/${ACCOUNT}`).set('Authorization', tokens.SUPER_ADMIN).send({ isPrimary: true })).status).toBe(200);
    expect(calls.map((c) => c.name)).toEqual(['list', 'create', 'update']);
    expect(calls[1]!.args[0]).toMatchObject({ level: ScopeLevel.ALL, permission: PERMISSION });
    expect(calls[1]!.args[1]).toMatchObject({ ifscCode: 'HDFC0001234', accountType: 'CURRENT' });
    expect(calls[2]!.args.slice(1)).toEqual([ACCOUNT, { isPrimary: true }]);
  });

  it('BR-331: an invalid body or id is 422 and never reaches the service', async () => {
    calls.length = 0;
    const bad = [
      request(server).post(base).set('Authorization', tokens.SUPER_ADMIN).send({ ...validCreate, accountNumber: '12' }),
      request(server).post(base).set('Authorization', tokens.SUPER_ADMIN).send({ ...validCreate, ifscCode: 'BAD' }),
      request(server).patch(`${base}/${ACCOUNT}`).set('Authorization', tokens.SUPER_ADMIN).send({}),
      request(server).patch(`${base}/not-a-uuid`).set('Authorization', tokens.SUPER_ADMIN).send({ isActive: false }),
    ];
    for (const res of await Promise.all(bad)) expect(res.status).toBe(422);
    expect(calls).toHaveLength(0);
  });
});
