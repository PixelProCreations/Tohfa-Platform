/**
 * Real HTTP through soilRouter, with the service built on an in-memory repo (no database).
 *
 * Two contracts are pinned here, both from docs/openapi.yaml:
 *
 *  1. GET /farms/{farmId}/soil-reports/export (BR-36). A request carrying `token` is a signed
 *     link minted by /soil-reports/download-link: no bearer token needed (the mobile app opens it
 *     in a browser), 403 when it does not verify. Anything else is the bearer route: the farmer
 *     gets their OWN farm's PDF (404 for any other farm), `redirect=true` is a 302 to a freshly
 *     signed link, and no bearer and no token is 401. Before the fix the bearer route never
 *     resolved a scope: bearer-only was 401 and `redirect=true` was a 500.
 *
 *  2. Out-of-range readings and calendar-impossible dates are a 422 from validate(), never a
 *     Postgres overflow/out-of-range 500.
 *
 * Kept in its own file because vi.mock is module-wide.
 */
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import type * as SoilServiceNs from './soil.service.js';
import type { SoilRepo } from './soil.repo.js';

const fixture = vi.hoisted(() => ({
  FARMER_A: '0b7f6a1e-1111-4111-8111-000000000001',
  USER_A: '0b7f6a1e-1111-4111-8111-000000000002',
  FARM_A: '0b7f6a1e-1111-4111-8111-000000000003',
  PLOT_A: '0b7f6a1e-1111-4111-8111-000000000004',
  FARMER_B: '0b7f6a1e-1111-4111-8111-000000000005',
  FARM_B: '0b7f6a1e-1111-4111-8111-000000000006',
  inserts: { soilTest: 0 },
}));

vi.mock('./soil.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof SoilServiceNs>();
  const farms = new Map([
    [fixture.FARM_A, fixture.FARMER_A],
    [fixture.FARM_B, fixture.FARMER_B],
  ]);
  const summary = (farmId: string, farmerId: string) => ({
    farmId,
    farmName: 'Green Meadows Farm',
    district: 'The Nilgiris',
    taluk: 'Ooty',
    village: 'Ketti',
    totalAcres: 5.5,
    farmerId,
    farmerName: 'Raman K',
    farmerMobile: '+919876543210',
    tohfaFarmerId: 'TF-2026-001',
  });
  const band = { low: 1, high: 2, belowLabel: 'B', insideLabel: 'I', aboveLabel: 'A' };
  const known: Partial<SoilRepo> = {
    async findOwnedPlotId(_db, args) {
      return farms.get(args.farmId) === args.farmerId && args.plotId === fixture.PLOT_A ? args.plotId : null;
    },
    async findOwnedFarmSummary(_db, farmId, farmerId) {
      return farms.get(farmId) === farmerId ? summary(farmId, farmerId) : null;
    },
    async findFarmSummaryById(_db, farmId) {
      const owner = farms.get(farmId);
      return owner === undefined ? null : summary(farmId, owner);
    },
    async listPlotsForFarm() {
      return [];
    },
    async getClassificationBands() {
      return { organicCarbon: band, ph: band, ec: band, tds: band, nitrogen: band, phosphorus: band, potassium: band };
    },
    async insertSoilTest() {
      fixture.inserts.soilTest += 1;
      throw new Error('validate() must reject this body before the service runs');
    },
  };
  // Any repo method this file does not exercise answers "nothing found".
  const repo = new Proxy(known, {
    get: (target, prop: string) => (target as Record<string, unknown>)[prop] ?? (async () => null),
  }) as SoilRepo;
  const db = { query: async () => ({ rows: [{ id: fixture.PLOT_A }], rowCount: 1 }) } as never;
  return {
    ...actual,
    soilService: actual.createSoilService({ repo, db, runTx: async (fn) => fn(db) }),
  };
});

describe('soil routes (HTTP, in-memory repo)', async () => {
  const { soilRouter } = await import('./soil.routes.js');
  const { signAccessToken } = await import('../../auth/jwt.js');
  const { errorHandler, notFoundHandler } = await import('../../http/errorHandler.js');
  const app = express();
  app.use(express.json());
  app.use('/v1/farms', soilRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);

  const farmerToken = signAccessToken({
    sub: fixture.USER_A,
    roles: [{ code: RoleCode.FARMER }],
    farmerId: fixture.FARMER_A,
    customerId: null,
  });
  const customerToken = signAccessToken({
    sub: fixture.USER_A,
    roles: [{ code: RoleCode.CUSTOMER }],
    farmerId: null,
    customerId: '0b7f6a1e-1111-4111-8111-000000000009',
  });
  const exportPath = (farmId: string, query = '') => `/v1/farms/${farmId}/soil-reports/export${query}`;
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  async function signedLink(farmId: string = fixture.FARM_A): Promise<string> {
    const res = await request(app)
      .get(`/v1/farms/${farmId}/soil-reports/download-link?period=All%20time`)
      .set(bearer(farmerToken));
    expect(res.status).toBe(200);
    return (res.body as { downloadUrl: string }).downloadUrl;
  }

  describe('GET /farms/{farmId}/soil-reports/export', () => {
    it('BR-36: a bearer-authenticated farmer downloads their own farm\'s PDF without a signed token', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_A, '?period=All%20time')).set(bearer(farmerToken));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
    });

    it('BR-36: a bearer download of another farmer\'s farm is 404, never the PDF', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_B)).set(bearer(farmerToken));
      expect(res.status).toBe(404);
      expect(res.headers['content-type']).not.toContain('application/pdf');
    });

    it('BR-36: redirect=true with a bearer token is a 302 to a signed link for the caller\'s own farm', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_A, '?redirect=true')).set(bearer(farmerToken));
      expect(res.status).toBe(302);
      expect(res.headers['location']).toContain(`/v1/farms/${fixture.FARM_A}/soil-reports/export?token=`);
    });

    it('BR-36: redirect=true for another farmer\'s farm is 404 and mints no link', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_B, '?redirect=true')).set(bearer(farmerToken));
      expect(res.status).toBe(404);
      expect(res.headers['location']).toBeUndefined();
    });

    it('redirect=false is honoured: the PDF itself, not a 302', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_A, '?redirect=false')).set(bearer(farmerToken));
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
    });

    it('BR-36: a bearer caller without farmer.soil.manage_own is 403', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_A)).set(bearer(customerToken));
      expect(res.status).toBe(403);
    });

    it('the signed link from /download-link still downloads with NO bearer token (mobile flow)', async () => {
      const res = await request(app).get(await signedLink());
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
    });

    it('a tampered signature is 403', async () => {
      const link = (await signedLink()).replace(/token=([0-9a-f])/, (_m, c: string) => `token=${c === 'a' ? 'b' : 'a'}`);
      const res = await request(app).get(link);
      expect(res.status).toBe(403);
    });

    it('a token without expires is 403 (an invalid signature), not 401', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_A, '?token=deadbeef'));
      expect(res.status).toBe(403);
    });

    it('no bearer token and no signed token is 401', async () => {
      const res = await request(app).get(exportPath(fixture.FARM_A));
      expect(res.status).toBe(401);
    });
  });

  describe('POST /farms/{farmId}/plots/{plotId}/soil-tests — out-of-range input is 422, never a DB 500', () => {
    const path = `/v1/farms/${fixture.FARM_A}/plots/${fixture.PLOT_A}/soil-tests`;
    const valid = { testDate: '2026-04-01', nextDueDate: '2026-10-01', organicCarbonPct: 0.6, ph: 6.8, ecDsPerM: 0.5 };

    it.each([
      ['ecDsPerM above numeric(5,2)', { ...valid, ecDsPerM: 1000 }],
      ['nitrogenKgPerHa above numeric(6,2)', { ...valid, nitrogenKgPerHa: 10000 }],
      ['tdsPpm above integer', { ...valid, tdsPpm: 2147483648 }],
      ['testDate 2026-02-30', { ...valid, testDate: '2026-02-30' }],
      ['nextDueDate 0000-01-01', { ...valid, nextDueDate: '0000-01-01' }],
    ])('%s is 422 VALIDATION_FAILED before any insert', async (_label, body) => {
      fixture.inserts.soilTest = 0;
      const res = await request(app).post(path).set(bearer(farmerToken)).send(body);
      expect(res.status).toBe(422);
      expect((res.body as { code: string }).code).toBe('VALIDATION_FAILED');
      expect(fixture.inserts.soilTest).toBe(0);
    });
  });
});
