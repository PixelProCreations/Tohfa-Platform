import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseMoney, RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { financeRepo } from './finance.repo.js';
import { createFinanceService } from './finance.service.js';

describe('BR-63: Finance dashboard summary, routes & RBAC', () => {
  let server: Server;

  const bearer = (roles: Array<{ code: RoleCode; warehouseId?: string; zoneId?: string }>) =>
    `Bearer ${signAccessToken({
      sub: IDS.userSuperAdmin,
      roles,
      farmerId: null,
      customerId: null,
    })}`;

  beforeAll(() => {
    server = createApp().listen(0);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-63: requires authentication and finance.dashboard.view', async () => {
    const endpoints = [
      '/v1/admin/finance/summary',
    ];

    for (const path of endpoints) {
      expect((await request(server).get(path)).status).toBe(401);
      const denied = await request(server)
        .get(path)
        .set('Authorization', bearer([{ code: RoleCode.CUSTOMER }]));
      expect(denied.status).toBe(403);
      expect(denied.body.code).toBe('FORBIDDEN');
    }
  });

  it('BR-63: rejects invalid query params with 422 before SQL', async () => {
    const auth = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    expect(
      (await request(server).get('/v1/admin/finance/summary?from=2026-12-01&to=2026-11-01').set('Authorization', auth))
        .status,
    ).toBe(422);
    expect(
      (await request(server).get('/v1/admin/finance/summary?extra=1').set('Authorization', auth)).status,
    ).toBe(422);
  });

  it('BR-63: computes netSummary = salesRevenue - expenses in exact paise arithmetic', async () => {
    const mockDb = {} as Executor;
    const svc = createFinanceService({
      repo: {
        ...financeRepo,
        async getReportMaxRangeDays() {
          return 366;
        },
        async getSummaryAggregates() {
          return {
            salesRevenue: parseMoney('1500.50'),
            farmerPurchaseValue: parseMoney('800.25'),
            outstandingDues: parseMoney('200.00'),
            expenses: parseMoney('300.75'),
            walletLiability: parseMoney('500.00'),
            pendingPayouts: { count: 2, total: parseMoney('450.00') },
            refunds: parseMoney('50.00'),
          };
        },
      },
      db: mockDb,
      runTx: async (fn) => fn(mockDb),
    });

    const authHeader = bearer([{ code: RoleCode.SUPER_ADMIN }]);
    expect(authHeader).toBeTruthy();

    const scope = {
      level: 'all' as const,
      permission: 'finance.dashboard.view',
      roleCode: RoleCode.SUPER_ADMIN,
      warehouseIds: [],
      zoneIds: [],
      userId: IDS.userSuperAdmin,
    };

    const summary = await svc.summary(scope, { from: '2026-11-01', to: '2026-11-30' });
    expect(summary.netSummary).toBe('1199.75');
    expect(summary.pendingPayouts).toEqual({ count: 2, total: '450.00' });
  });
});

describeIfDatabase('BR-63: Finance dashboard summary (PostgreSQL)', () => {
  let server: Server;

  const bearer = (roles: Array<{ code: RoleCode; warehouseId?: string }>) =>
    `Bearer ${signAccessToken({
      sub: IDS.userSuperAdmin,
      roles,
      farmerId: null,
      customerId: null,
    })}`;

  beforeAll(async () => {
    expect(await databaseReady('orders')).toBe(true);
    server = createApp().listen(0);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('BR-63: serves GET /v1/admin/finance/summary', async () => {
    const auth = bearer([{ code: RoleCode.SUPER_ADMIN }]);

    const summaryRes = await request(server)
      .get('/v1/admin/finance/summary?from=2026-01-01&to=2026-12-31')
      .set('Authorization', auth);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body).toMatchObject({
      from: '2026-01-01',
      to: '2026-12-31',
      salesRevenue: expect.stringMatching(/^-?\d+\.\d{2}$/),
      farmerPurchaseValue: expect.stringMatching(/^-?\d+\.\d{2}$/),
      outstandingDues: expect.stringMatching(/^-?\d+\.\d{2}$/),
      expenses: expect.stringMatching(/^-?\d+\.\d{2}$/),
      walletLiability: expect.stringMatching(/^-?\d+\.\d{2}$/),
      pendingPayouts: {
        count: expect.any(Number),
        total: expect.stringMatching(/^-?\d+\.\d{2}$/),
      },
      refunds: expect.stringMatching(/^-?\d+\.\d{2}$/),
      netSummary: expect.stringMatching(/^-?\d+\.\d{2}$/),
    });

    // Sub-warehouse scoping: unknown warehouseId returns 404
    const subAuth = bearer([{ code: RoleCode.SUB_WH_ADMIN, warehouseId: IDS.warehouseOoty }]);
    const missingRes = await request(server)
      .get(`/v1/admin/finance/summary?warehouseId=${newId()}`)
      .set('Authorization', subAuth);
    expect(missingRes.status).toBe(404);
  });
});
