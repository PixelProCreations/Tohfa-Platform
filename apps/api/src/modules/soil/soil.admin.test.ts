/**
 * Admin read-only soil view: GET /v1/admin/farmers/{farmerId}/soil-tests (BR-248).
 *
 * Three layers, kept in one file because vi.mock is module-wide:
 *
 *  1. Real HTTP through adminFarmerSoilRouter with the admin service built on an in-memory repo.
 *     This is where the permission gate is pinned (BR-248a): `farmer.soil.view` is granted to
 *     SUPER_ADMIN/TOHFA_ADMIN (all) and FARMER_ADMIN (own zone) only, so a Farmer, a Customer
 *     and both warehouse admins are 403 before any handler runs, while a Farmer Admin asking
 *     for a farmer in ANOTHER zone gets the same 404 as an unknown id (BR-108a).
 *  2. Service tests on the same fake: signed lab-report URL and never the storage key
 *     (BR-248b), labels identical to the farmer-side endpoint (BR-40b), a plot with no test
 *     (BR-248c), and no write at all (read-only, so no audit row).
 *  3. Integration tests against a real pool, each wrapped in a transaction that rolls back
 *     (BR-248 end to end; BR-248d which upload may be signed).
 */
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import type { ScopedWhere } from '../../rbac/requirePermission.js';
import type * as SoilServiceNs from './soil.service.js';
import type {
  AdminSoilPlotRow,
  ClassificationBands,
  SoilAdminRepo,
  SoilMetricKey,
  SoilRepo,
  SoilTestRecord,
} from './soil.repo.js';
import { SOIL_CLASSIFICATION_CONFIG_KEYS } from './soil.repo.js';
import { adminFarmerSoilResponse } from './soil.schema.js';
import { aScope, databaseReady, describeIfDatabase, newId } from '../../test/factories.js';

const h = vi.hoisted(() => {
  const fx = {
    ZONE_A: '0b7f6a1e-2222-4222-8222-00000000000a',
    ZONE_B: '0b7f6a1e-2222-4222-8222-00000000000b',
    FARMER_A: '0b7f6a1e-2222-4222-8222-000000000001',
    FARMER_B: '0b7f6a1e-2222-4222-8222-000000000002',
    FARM_A: '0b7f6a1e-2222-4222-8222-000000000003',
    PLOT_TESTED: '0b7f6a1e-2222-4222-8222-000000000004',
    PLOT_UNTESTED: '0b7f6a1e-2222-4222-8222-000000000005',
    TEST_ID: '0b7f6a1e-2222-4222-8222-000000000006',
    UPLOAD_ID: '0b7f6a1e-2222-4222-8222-000000000007',
    STORAGE_KEY: 'soil_test_report/0b7f6a1e-secret-key/lab.pdf',
    ADMIN_USER: '0b7f6a1e-2222-4222-8222-000000000008',
    WAREHOUSE: '0b7f6a1e-2222-4222-8222-000000000009',
    signed: [] as Array<{ key: string; ttl: number | undefined }>,
    dbQueries: 0,
  };

  /** Realistic bands, for real arithmetic. Test fixtures only, not seed data. */
  const BANDS: Record<SoilMetricKey, ClassificationBands> = {
    organicCarbon: { low: 0.51, high: 0.75, belowLabel: 'Low', insideLabel: 'Medium', aboveLabel: 'High' },
    ph: { low: 6.0, high: 7.5, belowLabel: 'Acidic', insideLabel: 'Good', aboveLabel: 'Alkaline' },
    ec: { low: 0.0, high: 1.0, belowLabel: 'Good', insideLabel: 'Good', aboveLabel: 'High' },
    tds: { low: 0, high: 500, belowLabel: 'Good', insideLabel: 'Good', aboveLabel: 'High' },
    nitrogen: { low: 280, high: 560, belowLabel: 'Low', insideLabel: 'Good', aboveLabel: 'High' },
    phosphorus: { low: 10, high: 25, belowLabel: 'Low', insideLabel: 'Good', aboveLabel: 'High' },
    potassium: { low: 110, high: 280, belowLabel: 'Low', insideLabel: 'Good', aboveLabel: 'High' },
  };

  function aSoilTest(overrides: Partial<SoilTestRecord> = {}): SoilTestRecord {
    return {
      id: fx.TEST_ID,
      plotId: fx.PLOT_TESTED,
      testDate: '2026-04-01',
      nextDueDate: '2026-10-01',
      organicCarbonPct: 0.4,
      ph: 5.2,
      ecDsPerM: 1.4,
      tdsPpm: 300,
      nitrogenKgPerHa: null,
      phosphorusKgPerHa: 18,
      potassiumKgPerHa: 300,
      limeStatus: 'Harmless',
      labReportUploadId: fx.UPLOAD_ID,
      createdAt: '2026-04-01T06:00:00.000Z',
      updatedAt: null,
      ...overrides,
    };
  }

  function defaultPlots(): AdminSoilPlotRow[] {
    return [
      {
        plotId: fx.PLOT_TESTED,
        plotName: 'Zone A',
        farmId: fx.FARM_A,
        farmName: 'Green Meadows',
        soilType: 'Loamy',
        latestTest: aSoilTest(),
        labReportStorageKey: fx.STORAGE_KEY,
      },
      {
        plotId: fx.PLOT_UNTESTED,
        plotName: 'Zone B',
        farmId: fx.FARM_A,
        farmName: 'Green Meadows',
        soilType: null,
        latestTest: null,
        labReportStorageKey: null,
      },
    ];
  }

  interface FakeOptions {
    plots?: AdminSoilPlotRow[];
    bands?: () => Promise<Record<SoilMetricKey, ClassificationBands>>;
  }

  /**
   * In-memory SoilAdminRepo. `findVisibleFarmerId` interprets the ScopedWhere the service built
   * from the real farmerScopeFilter: TRUE = unrestricted, FALSE = nothing, otherwise the farmer
   * is visible only when its zone (or its own id) is among the bound parameters.
   */
  function fakeAdminRepo(options: FakeOptions = {}): { repo: SoilAdminRepo; calls: { bands: number } } {
    const farmers = new Map([
      [fx.FARMER_A, fx.ZONE_A],
      [fx.FARMER_B, fx.ZONE_B],
    ]);
    const plots = options.plots ?? defaultPlots();
    const calls = { bands: 0 };
    const repo: SoilAdminRepo = {
      async findVisibleFarmerId(_db: Executor, where: ScopedWhere, farmerId: string) {
        const zone = farmers.get(farmerId);
        if (zone === undefined || where.sql === 'FALSE') return null;
        if (where.sql === 'TRUE') return farmerId;
        const bound = where.params.flat() as unknown[];
        return bound.includes(zone) || bound.includes(farmerId) ? farmerId : null;
      },
      async listLatestSoilTestsForFarmer(_db: Executor, farmerId: string) {
        return farmerId === fx.FARMER_A ? plots : [];
      },
      async getClassificationBands() {
        calls.bands += 1;
        return options.bands ? options.bands() : BANDS;
      },
    };
    return { repo, calls };
  }

  return { fx, BANDS, aSoilTest, defaultPlots, fakeAdminRepo };
});
const { fx, BANDS, aSoilTest, defaultPlots, fakeAdminRepo } = h;
type FakeOptions = Parameters<typeof fakeAdminRepo>[0];

const fakeStorage = {
  async generateReadUrl(key: string, ttl?: number): Promise<string> {
    fx.signed.push({ key, ttl });
    return `https://blob.test/signed/${fx.signed.length}?sig=opaque`;
  },
};

/** Every query reaching this executor would be a write the read-only route must never make. */
const countingDb: Executor = {
  query: async () => {
    fx.dbQueries += 1;
    return { rows: [], rowCount: 0 } as never;
  },
};

vi.mock('./soil.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof SoilServiceNs>();
  const { repo } = h.fakeAdminRepo();
  return {
    ...actual,
    adminSoilService: actual.createAdminSoilService({
      repo,
      db: { query: async () => ({ rows: [], rowCount: 0 }) } as never,
      storage: {
        async generateReadUrl() {
          return 'https://blob.test/signed/http?sig=opaque';
        },
      },
    }),
  };
});

function adminScope(overrides: Partial<ResolvedScope> = {}): ResolvedScope {
  return aScope({ level: ScopeLevel.ALL, permission: 'farmer.soil.view', roleCode: RoleCode.SUPER_ADMIN, ...overrides });
}

function farmerAdminScope(zoneId: string): ResolvedScope {
  return adminScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER_ADMIN, zoneIds: [zoneId] });
}

async function adminService(options: FakeOptions = {}) {
  const { createAdminSoilService } = await import('./soil.service.js');
  const { repo, calls } = fakeAdminRepo(options);
  return { svc: createAdminSoilService({ repo, db: countingDb, storage: fakeStorage }), calls };
}

// ---------------------------------------------------------------------------
// 1. HTTP — permission gate and cross-scope 404
// ---------------------------------------------------------------------------

describe('GET /v1/admin/farmers/{farmerId}/soil-tests (HTTP, in-memory repo)', async () => {
  const { adminFarmerSoilRouter } = await import('./soil.admin.routes.js');
  const { signAccessToken } = await import('../../auth/jwt.js');
  const { errorHandler, notFoundHandler } = await import('../../http/errorHandler.js');
  const app = express();
  app.use(express.json());
  app.use('/v1/admin/farmers', adminFarmerSoilRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);

  const token = (role: { code: RoleCode; zoneId?: string; warehouseId?: string }, farmerId: string | null = null) =>
    signAccessToken({ sub: fx.ADMIN_USER, roles: [role], farmerId, customerId: null });
  const get = (farmerId: string, bearer: string) =>
    request(app).get(`/v1/admin/farmers/${farmerId}/soil-tests`).set('Authorization', `Bearer ${bearer}`);

  it('BR-248a: a Farmer Admin gets 404 for a farmer in another zone, and 200 for its own zone', async () => {
    const zoneA = token({ code: RoleCode.FARMER_ADMIN, zoneId: fx.ZONE_A });
    const foreign = await get(fx.FARMER_B, zoneA);
    expect(foreign.status).toBe(404);
    expect(JSON.stringify(foreign.body)).not.toContain('Green Meadows');

    const own = await get(fx.FARMER_A, zoneA);
    expect(own.status).toBe(200);
    expect(own.body.items).toHaveLength(2);
  });

  it('BR-248a: an unknown farmer is the same 404 as an out-of-scope one', async () => {
    const res = await get(newId(), token({ code: RoleCode.SUPER_ADMIN }));
    expect(res.status).toBe(404);
  });

  it.each([
    ['FARMER', { code: RoleCode.FARMER }, fx.FARMER_A],
    ['CUSTOMER', { code: RoleCode.CUSTOMER }, null],
    ['MAIN_WH_ADMIN', { code: RoleCode.MAIN_WH_ADMIN, warehouseId: fx.WAREHOUSE }, null],
    ['SUB_WH_ADMIN', { code: RoleCode.SUB_WH_ADMIN, warehouseId: fx.WAREHOUSE }, null],
  ] as const)('BR-248a: %s holds no farmer.soil.view and is 403', async (_label, role, farmerId) => {
    const res = await get(fx.FARMER_A, token(role, farmerId));
    expect(res.status).toBe(403);
  });

  it('BR-248a: TOHFA_ADMIN reads a farmer in any zone', async () => {
    const res = await get(fx.FARMER_B, token({ code: RoleCode.TOHFA_ADMIN }));
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });

  it('a non-UUID farmerId is 422 from validate(), not a DB error', async () => {
    const res = await get('not-a-uuid', token({ code: RoleCode.SUPER_ADMIN }));
    expect(res.status).toBe(422);
  });
});

// ---------------------------------------------------------------------------
// 2. Service
// ---------------------------------------------------------------------------

describe('adminSoilService.listFarmerSoilTests', () => {
  it('BR-248a: a Farmer Admin scope confined to another zone is NOT_FOUND, never FORBIDDEN', async () => {
    const { svc } = await adminService();
    await expect(svc.listFarmerSoilTests(farmerAdminScope(fx.ZONE_B), fx.FARMER_A)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('BR-248b: the lab report is a 15-minute signed readUrl and the storage key is never returned', async () => {
    fx.signed.length = 0;
    const { svc } = await adminService();
    const before = Date.now();
    const result = await svc.listFarmerSoilTests(adminScope(), fx.FARMER_A);

    expect(() => adminFarmerSoilResponse.parse(result)).not.toThrow();
    expect(fx.signed).toEqual([{ key: fx.STORAGE_KEY, ttl: 15 }]);
    const tested = result.items.find((item) => item.plotId === fx.PLOT_TESTED);
    expect(tested?.labReport?.readUrl).toBe('https://blob.test/signed/1?sig=opaque');
    const expiresAt = Date.parse(tested?.labReport?.expiresAt ?? '');
    expect(expiresAt).toBeGreaterThanOrEqual(before + 15 * 60 * 1000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 15 * 60 * 1000);

    const wire = JSON.stringify(result);
    expect(wire).not.toContain(fx.STORAGE_KEY);
    expect(wire).not.toContain('storageKey');
    expect(wire).not.toContain('StorageKey');
  });

  it('BR-40b: admin labels equal the farmer-side labels for the same reading', async () => {
    const { createSoilService } = await import('./soil.service.js');
    const record = aSoilTest();
    const known: Partial<SoilRepo> = {
      async findOwnedPlotId(_db, args) {
        return args.plotId;
      },
      async listSoilTests() {
        return [record];
      },
      async getClassificationBands() {
        return BANDS;
      },
    };
    const farmerRepo = new Proxy(known, {
      get: (target, prop: string) => (target as Record<string, unknown>)[prop] ?? (async () => null),
    }) as SoilRepo;
    const farmerSvc = createSoilService({ repo: farmerRepo, db: countingDb, runTx: async (fn) => fn(countingDb) });
    const [farmerSide] = await farmerSvc.listSoilTests(
      aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, farmerId: fx.FARMER_A }),
      fx.FARM_A,
      fx.PLOT_TESTED,
    );

    const { svc } = await adminService({ plots: [{ ...defaultPlots()[0]!, latestTest: record }] });
    const adminSide = (await svc.listFarmerSoilTests(adminScope(), fx.FARMER_A)).items[0]?.latestTest;

    const labels = (r: typeof farmerSide | null) => ({
      organicCarbonLabel: r?.organicCarbonLabel,
      phLabel: r?.phLabel,
      ecLabel: r?.ecLabel,
      tdsLabel: r?.tdsLabel,
      nitrogenLabel: r?.nitrogenLabel,
      phosphorusLabel: r?.phosphorusLabel,
      potassiumLabel: r?.potassiumLabel,
    });
    expect(labels(adminSide)).toEqual(labels(farmerSide));
    expect(labels(adminSide)).toEqual({
      organicCarbonLabel: 'Low',
      phLabel: 'Acidic',
      ecLabel: 'High',
      tdsLabel: 'Good',
      nitrogenLabel: null,
      phosphorusLabel: 'Good',
      potassiumLabel: 'High',
    });
  });

  it('BR-248c: a plot with no soil test returns latestTest null and labReport null', async () => {
    const { svc } = await adminService();
    const result = await svc.listFarmerSoilTests(adminScope(), fx.FARMER_A);
    const untested = result.items.find((item) => item.plotId === fx.PLOT_UNTESTED);
    expect(untested).toEqual({
      plotId: fx.PLOT_UNTESTED,
      plotName: 'Zone B',
      farmId: fx.FARM_A,
      farmName: 'Green Meadows',
      soilType: null,
      latestTest: null,
      labReport: null,
    });
  });

  it('BR-248c: when no plot has a test the classification bands are not read (no 503 on an unconfigured deploy)', async () => {
    const plots = defaultPlots().map((plot) => ({ ...plot, latestTest: null, labReportStorageKey: null }));
    const { svc, calls } = await adminService({
      plots,
      bands: async () => {
        throw new Error('bands must not be read when there is nothing to classify');
      },
    });
    const result = await svc.listFarmerSoilTests(adminScope(), fx.FARMER_A);
    expect(result.items.map((item) => item.latestTest)).toEqual([null, null]);
    expect(calls.bands).toBe(0);
  });

  it('BR-248: read-only, so no write and no audit_log row reaches the database', async () => {
    fx.dbQueries = 0;
    const { svc } = await adminService();
    await svc.listFarmerSoilTests(adminScope(), fx.FARMER_A);
    expect(fx.dbQueries).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 3. Integration — real Postgres, rolled back
// ---------------------------------------------------------------------------

describeIfDatabase('adminSoilService (integration against PostgreSQL)', () => {
  it('BR-248: lists every plot with its LATEST test (dates as written) and a signed lab report, scope-confined', async () => {
    const ready = await Promise.all(['plots', 'soil_test_records', 'uploads', 'zones'].map(databaseReady));
    if (ready.some((r) => !r)) {
      console.warn('[skip] soil/admin tables not reachable — run `pnpm db:migrate` against the _test database');
      return;
    }
    const { pool } = await import('../../db/pool.js');
    const { createAdminSoilService } = await import('./soil.service.js');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const userId = newId();
      await client.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status) VALUES ($1, $2, 'Admin Soil Farmer', 'FARMER', 'ACTIVE')`,
        [userId, `+9196${Math.floor(10000000 + Math.random() * 89999999)}`],
      );
      const farmerId = newId();
      await client.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
        farmerId,
        userId,
        `TOHFA-AS-${farmerId.slice(0, 8)}`,
      ]);
      const farmId = newId();
      await client.query(
        `INSERT INTO farms (id, farmer_id, name, district) VALUES ($1, $2, 'Admin Soil Farm', 'The Nilgiris')`,
        [farmId, farmerId],
      );
      const testedPlot = newId();
      const untestedPlot = newId();
      await client.query(
        `INSERT INTO plots (id, farm_id, name, soil_type, created_at)
         VALUES ($1, $3, 'Plot 1', 'Loamy', now() - interval '1 day'), ($2, $3, 'Plot 2', NULL, now())`,
        [testedPlot, untestedPlot, farmId],
      );
      const uploadId = newId();
      const storageKey = `soil_test_report/${uploadId}.pdf`;
      await client.query(
        `INSERT INTO uploads (id, storage_key, bucket, mime_type, size_bytes, uploaded_by)
         VALUES ($1, $2, 'test', 'application/pdf', 10, $3)`,
        [uploadId, storageKey, userId],
      );
      await client.query(
        `INSERT INTO soil_test_records (plot_id, test_date, next_due_date, organic_carbon_pct, ph, ec_ds_per_m, lab_report_upload_id)
         VALUES ($1, '2026-01-10', '2026-07-10', 0.6, 6.8, 0.5, NULL),
                ($1, '2026-04-01', '2026-10-01', 0.6, 5.0, 0.5, $2)`,
        [testedPlot, uploadId],
      );
      // test fixture only, rolled back: the real bands are owner/agronomy data (BR-40).
      for (const key of Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS)) {
        await client.query(
          `INSERT INTO system_config (key, value, data_type, description)
           VALUES ($1, $2::jsonb, 'json', 'test fixture only (BR-40), rolled back')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [key, JSON.stringify({ low: 6, high: 7.5, belowLabel: 'B', insideLabel: 'I', aboveLabel: 'A' })],
        );
      }

      const signed: string[] = [];
      const svc = createAdminSoilService({
        db: client,
        storage: {
          async generateReadUrl(key: string) {
            signed.push(key);
            return 'https://blob.test/signed/it';
          },
        },
      });

      const result = await svc.listFarmerSoilTests(adminScope(), farmerId);
      expect(() => adminFarmerSoilResponse.parse(result)).not.toThrow();
      expect(result.items.map((item) => item.plotName)).toEqual(['Plot 1', 'Plot 2']);
      const [first, second] = result.items;
      expect([first?.latestTest?.testDate, first?.latestTest?.nextDueDate]).toEqual(['2026-04-01', '2026-10-01']);
      expect(first?.latestTest?.phLabel).toBe('B');
      expect(first?.farmName).toBe('Admin Soil Farm');
      expect(first?.soilType).toBe('Loamy');
      expect(first?.labReport?.readUrl).toBe('https://blob.test/signed/it');
      expect(signed).toEqual([storageKey]);
      expect(JSON.stringify(result)).not.toContain(storageKey);
      expect(second?.latestTest).toBeNull();
      expect(second?.labReport).toBeNull();

      // A Farmer Admin of some other zone cannot see this (zone-less) farmer: 404.
      await expect(svc.listFarmerSoilTests(farmerAdminScope(newId()), farmerId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  // Added 2026-12-22 (spec-gap addition, not yet owner-reviewed): the admin link signs only the
  // file the farmer attached to THAT plot's latest test, mirroring the farmer-side BR-260d check.
  it('BR-248d: signs only the upload of the same latest test, owned by the same farmer, never a fallback', async () => {
    const ready = await Promise.all(['plots', 'soil_test_records', 'uploads', 'zones'].map(databaseReady));
    if (ready.some((r) => !r)) {
      console.warn('[skip] soil/admin tables not reachable — run `pnpm db:migrate` against the _test database');
      return;
    }
    const { pool } = await import('../../db/pool.js');
    const { createAdminSoilService } = await import('./soil.service.js');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const mobile = () => `+9195${Math.floor(10000000 + Math.random() * 89999999)}`;
      const [userA, userB] = [newId(), newId()];
      await client.query(
        `INSERT INTO users (id, mobile, full_name, user_type, status)
         VALUES ($1, $2, 'Soil Farmer A', 'FARMER', 'ACTIVE'), ($3, $4, 'Soil Farmer B', 'FARMER', 'ACTIVE')`,
        [userA, mobile(), userB, mobile()],
      );
      const [farmerA, farmerB] = [newId(), newId()];
      await client.query(
        `INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3), ($4, $5, $6)`,
        [farmerA, userA, `TOHFA-AA-${farmerA.slice(0, 8)}`, farmerB, userB, `TOHFA-AB-${farmerB.slice(0, 8)}`],
      );
      const [farmA, farmB] = [newId(), newId()];
      await client.query(
        `INSERT INTO farms (id, farmer_id, name, district, created_at)
         VALUES ($1, $3, 'Farm A', 'The Nilgiris', now() - interval '1 day'), ($2, $4, 'Farm B', 'The Nilgiris', now())`,
        [farmA, farmB, farmerA, farmerB],
      );
      // Same plot name on both farmers, so only the id can tell them apart.
      const [own, foreign, noReport, deleted, plotB] = [newId(), newId(), newId(), newId(), newId()];
      await client.query(
        `INSERT INTO plots (id, farm_id, name, created_at)
         VALUES ($1, $6, 'Zone 1', now() - interval '4 hours'), ($2, $6, 'Foreign', now() - interval '3 hours'),
                ($3, $6, 'No report', now() - interval '2 hours'), ($4, $6, 'Deleted', now() - interval '1 hour'),
                ($5, $7, 'Zone 1', now())`,
        [own, foreign, noReport, deleted, plotB, farmA, farmB],
      );
      const upload = async (owner: string, gone = false) => {
        const id = newId();
        const key = `soil_test_report/${id}.pdf`;
        await client.query(
          `INSERT INTO uploads (id, storage_key, bucket, mime_type, size_bytes, uploaded_by, deleted_at)
           VALUES ($1, $2, 'test', 'application/pdf', 10, $3, ${gone ? 'now()' : 'NULL'})`,
          [id, key, owner],
        );
        return { id, key };
      };
      const [ownOld, ownNew, ofB, olderOnNoReport, gone] = [
        await upload(userA),
        await upload(userA),
        await upload(userB),
        await upload(userA),
        await upload(userA, true),
      ];
      await client.query(
        `INSERT INTO soil_test_records (plot_id, test_date, next_due_date, organic_carbon_pct, ph, ec_ds_per_m, lab_report_upload_id)
         VALUES ($1, '2026-01-10', '2026-07-10', 0.6, 6.8, 0.5, $6),
                ($1, '2026-04-01', '2026-10-01', 0.6, 6.8, 0.5, $7),
                ($2, '2026-04-01', '2026-10-01', 0.6, 6.8, 0.5, $8),
                ($3, '2026-01-10', '2026-07-10', 0.6, 6.8, 0.5, $9),
                ($3, '2026-04-01', '2026-10-01', 0.6, 6.8, 0.5, NULL),
                ($4, '2026-04-01', '2026-10-01', 0.6, 6.8, 0.5, $10),
                ($5, '2026-05-01', '2026-11-01', 0.6, 6.8, 0.5, $8)`,
        [own, foreign, noReport, deleted, plotB, ownOld.id, ownNew.id, ofB.id, olderOnNoReport.id, gone.id],
      );
      for (const key of Object.values(SOIL_CLASSIFICATION_CONFIG_KEYS)) {
        await client.query(
          `INSERT INTO system_config (key, value, data_type, description)
           VALUES ($1, $2::jsonb, 'json', 'test fixture only (BR-40), rolled back')
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [key, JSON.stringify({ low: 6, high: 7.5, belowLabel: 'B', insideLabel: 'I', aboveLabel: 'A' })],
        );
      }

      const svc = createAdminSoilService({
        db: client,
        storage: { generateReadUrl: async (key: string) => `https://blob.test/${key}` },
      });
      const result = await svc.listFarmerSoilTests(adminScope(), farmerA);
      const urlOf = (plotId: string) => result.items.find((item) => item.plotId === plotId)?.labReport?.readUrl ?? null;

      expect(result.items.map((item) => item.plotId)).toEqual([own, foreign, noReport, deleted]);
      // The latest test's own file, not the older test's.
      expect(urlOf(own)).toBe(`https://blob.test/${ownNew.key}`);
      // A row pointing at another farmer's upload is never signed for this farmer.
      expect(urlOf(foreign)).toBeNull();
      // The latest test has no report: no fallback to an older test's report.
      expect(urlOf(noReport)).toBeNull();
      // A deleted upload is never signed.
      expect(urlOf(deleted)).toBeNull();
      expect(result.items.find((item) => item.plotId === foreign)?.latestTest).not.toBeNull();

      // Farmer B sees B's own upload on B's own plot.
      const forB = await svc.listFarmerSoilTests(adminScope(), farmerB);
      expect(forB.items.map((item) => item.labReport?.readUrl ?? null)).toEqual([`https://blob.test/${ofB.key}`]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });
});
