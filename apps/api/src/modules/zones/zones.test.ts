import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { databaseReady, describeIfDatabase, newId } from '../../test/factories.js';
import { randomMobile } from '../../test/dbFixtures.js';
import { createZonesService, deriveShortCode, maskMobile, zonesService } from './zones.service.js';
import type { ZoneDetailRow, ZoneListRow, ZonesRepo } from './zones.repo.js';

describe('Zones Unit Logic', () => {
  it('deriveShortCode strips ZONE prefix and returns 3-char uppercase short code', () => {
    expect(deriveShortCode('ZONE-OOTY')).toBe('OOT');
    expect(deriveShortCode('ZONE-COON')).toBe('COO');
    expect(deriveShortCode('ZONE-KOTA')).toBe('KOT');
    expect(deriveShortCode('ZONE-GUDA')).toBe('GUD');
    expect(deriveShortCode('ZONE_TEST')).toBe('TES');
    expect(deriveShortCode('DEMO-ZONE')).toBe('DEM');
    expect(deriveShortCode('AB')).toBe('AB');
  });

  it('maskMobile masks all but the last 4 digits per BR-92', () => {
    expect(maskMobile('+919876543210')).toBe('*********3210');
    expect(maskMobile('1234')).toBe('****');
    expect(maskMobile('12')).toBe('**');
    expect(maskMobile('')).toBe('');
  });
});

describe('Zones DTO derived fields (BR-313, unit)', () => {
  const row: ZoneListRow = {
    id: '30000000-0000-4000-8000-000000000001',
    code: 'ZONE-X',
    name: 'X',
    warehouseId: null,
    warehouseName: null,
    description: null,
    taluks: [],
    isActive: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-02-03T04:05:06Z'),
    district: null,
    farmAreaAcres: null,
  };
  const repoOf = (list: ZoneListRow[], detail: ZoneDetailRow | null): ZonesRepo =>
    ({ list: async () => list, findById: async () => detail }) as unknown as ZonesRepo;
  const scope = {
    userId: newId(),
    roleCode: RoleCode.SUPER_ADMIN,
    level: ScopeLevel.ALL,
    permission: 'zone.view',
    warehouseIds: [],
    zoneIds: [],
  } as never;

  it('BR-313: a zone with no taluks and no farms serialises district null, farmAreaAcres null and an ISO updatedAt', async () => {
    const [item] = await createZonesService(repoOf([row], null)).list(scope, { status: 'ALL' });
    expect(item).toMatchObject({ district: null, farmAreaAcres: null, updatedAt: '2026-02-03T04:05:06.000Z', isActive: false });
  });

  it('BR-313: the acres string passes through untouched (never re-computed as a float) and the manager mobile stays masked', async () => {
    const detail: ZoneDetailRow = {
      ...row,
      taluks: ['Ooty'],
      district: 'The Nilgiris',
      farmAreaAcres: '3.75',
      manager: { userId: newId(), fullName: 'M', mobile: '+919876543210' },
    };
    const got = await createZonesService(repoOf([], detail)).get(scope, detail.id);
    expect(got).toMatchObject({ district: 'The Nilgiris', farmAreaAcres: '3.75', manager: { mobile: '*********3210' } });
  });

  it('BR-313: updatedAt falls back to createdAt for a zone that was never edited', async () => {
    const [item] = await createZonesService(repoOf([{ ...row, updatedAt: null }], null)).list(scope, { status: 'ALL' });
    expect(item!.updatedAt).toBe('2026-01-01T00:00:00.000Z');
  });
});

describeIfDatabase('Zones Module (BR-161 Priority 1)', () => {
  const app = createApp();
  let ready = false;

  let superAdminToken: string;
  let tohfaAdminToken: string;
  let mainWhAdminToken: string;
  let subWhAdminToken: string;
  let farmerToken: string;
  let customerToken: string;
  let farmerAdminUserId: string;
  let farmerAdminToken: string;

  let ootyZoneId: string;
  let ootyWarehouseId: string;
  let kotagiriZoneId: string;
  let kotagiriWarehouseId: string;
  let gudalurZoneId: string;

  const createdUserIds: string[] = [];
  const createdZoneIds: string[] = [];
  const createdFarmerIds: string[] = [];

  beforeAll(async () => {
    ready = await databaseReady('zones');
    if (!ready) return;

    // Retrieve canonical seed zones and warehouses
    const ootyRes = await pool.query<{ id: string; warehouse_id: string }>(
      `SELECT id, warehouse_id FROM zones WHERE code = 'ZONE-OOTY' LIMIT 1`,
    );
    ootyZoneId = ootyRes.rows[0]!.id;
    ootyWarehouseId = ootyRes.rows[0]!.warehouse_id;

    const kotagiriRes = await pool.query<{ id: string; warehouse_id: string }>(
      `SELECT id, warehouse_id FROM zones WHERE code = 'ZONE-KOTA' LIMIT 1`,
    );
    kotagiriZoneId = kotagiriRes.rows[0]!.id;
    kotagiriWarehouseId = kotagiriRes.rows[0]!.warehouse_id;

    const gudalurRes = await pool.query<{ id: string }>(
      `SELECT id FROM zones WHERE code = 'ZONE-GUDA' LIMIT 1`,
    );
    gudalurZoneId = gudalurRes.rows[0]!.id;

    // Helper to create test user and token
    const makeUserWithRole = async (
      roleCode: RoleCode,
      fullName: string,
      userType: 'ADMIN' | 'FARMER' | 'CUSTOMER',
      extraRoleFields: { warehouseId?: string; zoneId?: string } = {},
    ): Promise<{ userId: string; token: string }> => {
      const userId = newId();
      createdUserIds.push(userId);
      await pool.query(
        `INSERT INTO users (id, mobile, user_type, full_name, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [userId, randomMobile(), userType, fullName],
      );

      const roleRes = await pool.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [roleCode]);
      const roleId = roleRes.rows[0]!.id;

      await pool.query(
        `INSERT INTO user_roles (user_id, role_id, role_code, warehouse_id, zone_id)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, roleId, roleCode, extraRoleFields.warehouseId ?? null, extraRoleFields.zoneId ?? null],
      );

      const token = signAccessToken({
        sub: userId,
        roles: [
          {
            code: roleCode,
            ...(extraRoleFields.warehouseId ? { warehouseId: extraRoleFields.warehouseId } : {}),
            ...(extraRoleFields.zoneId ? { zoneId: extraRoleFields.zoneId } : {}),
          },
        ],
        customerId: userType === 'CUSTOMER' ? newId() : null,
        farmerId: userType === 'FARMER' ? newId() : null,
      });

      return { userId, token };
    };

    const sa = await makeUserWithRole(RoleCode.SUPER_ADMIN, 'Super Admin Zone Test', 'ADMIN');
    superAdminToken = sa.token;

    const ta = await makeUserWithRole(RoleCode.TOHFA_ADMIN, 'Tohfa Admin Zone Test', 'ADMIN');
    tohfaAdminToken = ta.token;

    const mw = await makeUserWithRole(RoleCode.MAIN_WH_ADMIN, 'Main WH Admin Zone Test', 'ADMIN', {
      warehouseId: ootyWarehouseId,
    });
    mainWhAdminToken = mw.token;

    const sw = await makeUserWithRole(RoleCode.SUB_WH_ADMIN, 'Sub WH Admin Zone Test', 'ADMIN', {
      warehouseId: kotagiriWarehouseId,
    });
    subWhAdminToken = sw.token;

    const fa = await makeUserWithRole(RoleCode.FARMER_ADMIN, 'Kotagiri FA Zone Test', 'ADMIN', {
      zoneId: kotagiriZoneId,
    });
    farmerAdminUserId = fa.userId;
    farmerAdminToken = fa.token;

    const farmer = await makeUserWithRole(RoleCode.FARMER, 'Farmer Zone Test', 'FARMER');
    farmerToken = farmer.token;

    const customer = await makeUserWithRole(RoleCode.CUSTOMER, 'Customer Zone Test', 'CUSTOMER');
    customerToken = customer.token;
  });

  afterAll(async () => {
    if (!ready) return;

    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`UPDATE users SET deleted_at = now() WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }

    if (createdFarmerIds.length > 0) {
      await pool.query(`DELETE FROM farms WHERE farmer_id = ANY($1::uuid[])`, [createdFarmerIds]);
      await pool.query(`DELETE FROM farmers WHERE id = ANY($1::uuid[])`, [createdFarmerIds]);
    }

    if (createdZoneIds.length > 0) {
      await pool.query(`UPDATE farmers SET zone_id = $1 WHERE zone_id = ANY($2::uuid[])`, [ootyZoneId, createdZoneIds]);
      await pool.query(`DELETE FROM zone_taluks WHERE zone_id = ANY($1::uuid[])`, [createdZoneIds]);
      await pool.query(`UPDATE zones SET deleted_at = now(), is_active = false WHERE id = ANY($1::uuid[])`, [createdZoneIds]);
    }
  });

  describe('BR-161a: GET /admin/zones (List)', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get('/v1/admin/zones');
      expect(res.status).toBe(401);
    });

    it('returns 403 when called by FARMER or CUSTOMER', async () => {
      const farmerRes = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(farmerRes.status).toBe(403);

      const customerRes = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(customerRes.status).toBe(403);
    });

    it('returns 200 for SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN, and SUB_WH_ADMIN with all zones', async () => {
      for (const token of [superAdminToken, tohfaAdminToken, mainWhAdminToken, subWhAdminToken]) {
        const res = await request(app)
          .get('/v1/admin/zones')
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(200);
        expect(Array.isArray(res.body)).toBe(true);
        expect(res.body.length).toBeGreaterThanOrEqual(4);
      }
    });

    it('enforces strict allow-list keys on every zone item (never leaks internal or manager fields)', async () => {
      const res = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);

      const expectedKeys = [
        'code',
        'createdAt',
        'description',
        'district',
        'farmAreaAcres',
        'id',
        'isActive',
        'name',
        'shortCode',
        'taluks',
        'updatedAt',
        'warehouseId',
        'warehouseName',
      ].sort();

      for (const item of res.body) {
        expect(Object.keys(item).sort()).toEqual(expectedKeys);
        expect(item).not.toHaveProperty('manager');
        expect(item).not.toHaveProperty('deleted_at');
        expect(item).not.toHaveProperty('updated_at'); // snake_case column; the DTO exposes `updatedAt` (BR-313)
      }
    });

    it('includes all 4 canonical seed zones with correctly derived shortCode', async () => {
      const res = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);

      const ooty = res.body.find((z: { code: string }) => z.code === 'ZONE-OOTY');
      expect(ooty).toBeDefined();
      expect(ooty.shortCode).toBe('OOT');
      expect(ooty.name).toBe('Ooty Zone');
      expect(ooty.warehouseId).toBe(ootyWarehouseId);

      const coon = res.body.find((z: { code: string }) => z.code === 'ZONE-COON');
      expect(coon).toBeDefined();
      expect(coon.shortCode).toBe('COO');

      const kota = res.body.find((z: { code: string }) => z.code === 'ZONE-KOTA');
      expect(kota).toBeDefined();
      expect(kota.shortCode).toBe('KOT');

      const guda = res.body.find((z: { code: string }) => z.code === 'ZONE-GUDA');
      expect(guda).toBeDefined();
      expect(guda.shortCode).toBe('GUD');
    });

    it('aggregates mapped taluks ordered alphabetically from zone_taluks', async () => {
      const res = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);

      const ooty = res.body.find((z: { code: string }) => z.code === 'ZONE-OOTY');
      expect(ooty.taluks).toEqual(['Kundah', 'Ooty', 'Udhagamandalam']);

      const guda = res.body.find((z: { code: string }) => z.code === 'ZONE-GUDA');
      expect(guda.taluks).toEqual(['Gudalur', 'Pandalur']);

      const kota = res.body.find((z: { code: string }) => z.code === 'ZONE-KOTA');
      expect(kota.taluks).toEqual(['Kotagiri']);
    });

    it('filters by warehouseId when requested', async () => {
      const res = await request(app)
        .get(`/v1/admin/zones?warehouseId=${ootyWarehouseId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThanOrEqual(1);
      for (const item of res.body) {
        expect(item.warehouseId).toBe(ootyWarehouseId);
      }
    });

    it('filters by status: ACTIVE (default), INACTIVE, and ALL', async () => {
      // Create an inactive fixture zone
      const inactiveZoneId = newId();
      createdZoneIds.push(inactiveZoneId);
      await pool.query(
        `INSERT INTO zones (id, code, name, warehouse_id, is_active)
         VALUES ($1, 'ZONE-TEST-INACT', 'Inactive Test Zone', $2, false)`,
        [inactiveZoneId, ootyWarehouseId],
      );

      // Default should not include inactive zone
      const defaultRes = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(defaultRes.status).toBe(200);
      expect(defaultRes.body.some((z: { id: string }) => z.id === inactiveZoneId)).toBe(false);

      // ?status=ACTIVE should not include inactive zone
      const activeRes = await request(app)
        .get('/v1/admin/zones?status=ACTIVE')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(activeRes.status).toBe(200);
      expect(activeRes.body.some((z: { id: string }) => z.id === inactiveZoneId)).toBe(false);

      // ?status=INACTIVE should include inactive zone
      const inactiveRes = await request(app)
        .get('/v1/admin/zones?status=INACTIVE')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(inactiveRes.status).toBe(200);
      expect(inactiveRes.body.some((z: { id: string }) => z.id === inactiveZoneId)).toBe(true);
      for (const z of inactiveRes.body) {
        expect(z.isActive).toBe(false);
      }

      // ?status=ALL should include both active and inactive
      const allRes = await request(app)
        .get('/v1/admin/zones?status=ALL')
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(allRes.status).toBe(200);
      expect(allRes.body.some((z: { id: string }) => z.id === inactiveZoneId)).toBe(true);
      expect(allRes.body.some((z: { id: string }) => z.id === ootyZoneId)).toBe(true);
    });

    it('FARMER_ADMIN sees only their assigned zone in the list', async () => {
      const res = await request(app)
        .get('/v1/admin/zones')
        .set('Authorization', `Bearer ${farmerAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.length).toBe(1);
      expect(res.body[0].id).toBe(kotagiriZoneId);
      expect(res.body[0].code).toBe('ZONE-KOTA');
    });

    it('FARMER_ADMIN with no assigned zone returns empty list', async () => {
      const emptyScopeFa = {
        userId: newId(),
        roleCode: 'FARMER_ADMIN' as const,
        level: ScopeLevel.OWN,
        permission: 'zone.view',
        warehouseIds: [],
        zoneIds: [],
      };
      const result = await zonesService.list(emptyScopeFa, {});
      expect(result).toEqual([]);
    });
  });

  describe('BR-161b: GET /admin/zones/:id (Detail)', () => {
    it('returns 401 when unauthenticated', async () => {
      const res = await request(app).get(`/v1/admin/zones/${ootyZoneId}`);
      expect(res.status).toBe(401);
    });

    it('returns 403 when called by FARMER or CUSTOMER', async () => {
      const res1 = await request(app)
        .get(`/v1/admin/zones/${ootyZoneId}`)
        .set('Authorization', `Bearer ${farmerToken}`);
      expect(res1.status).toBe(403);

      const res2 = await request(app)
        .get(`/v1/admin/zones/${ootyZoneId}`)
        .set('Authorization', `Bearer ${customerToken}`);
      expect(res2.status).toBe(403);
    });

    it('returns 404 for unknown zone UUID', async () => {
      const unknownId = newId();
      const res = await request(app)
        .get(`/v1/admin/zones/${unknownId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(404);
    });

    it('returns 404 for soft-deleted zone', async () => {
      const deletedZoneId = newId();
      createdZoneIds.push(deletedZoneId);
      await pool.query(
        `INSERT INTO zones (id, code, name, warehouse_id, is_active, deleted_at)
         VALUES ($1, 'ZONE-DEL-TEST', 'Deleted Test Zone', $2, false, now())`,
        [deletedZoneId, ootyWarehouseId],
      );

      const res = await request(app)
        .get(`/v1/admin/zones/${deletedZoneId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(404);
    });

    it('enforces strict allow-list keys on zone detail (including manager)', async () => {
      const res = await request(app)
        .get(`/v1/admin/zones/${kotagiriZoneId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);

      const expectedKeys = [
        'code',
        'createdAt',
        'description',
        'district',
        'farmAreaAcres',
        'id',
        'isActive',
        'manager',
        'name',
        'shortCode',
        'taluks',
        'updatedAt',
        'warehouseId',
        'warehouseName',
      ].sort();

      expect(Object.keys(res.body).sort()).toEqual(expectedKeys);
      expect(res.body.code).toBe('ZONE-KOTA');
      expect(res.body.shortCode).toBe('KOT');
      expect(res.body.taluks).toEqual(['Kotagiri']);
    });

    it('resolves active zone manager and masks mobile per BR-92 (*********XXXX)', async () => {
      // kotagiriZoneId has farmerAdminUserId assigned in beforeAll
      const res = await request(app)
        .get(`/v1/admin/zones/${kotagiriZoneId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);

      expect(res.body.manager).not.toBeNull();
      expect(res.body.manager.userId).toBe(farmerAdminUserId);
      expect(res.body.manager.fullName).toBe('Kotagiri FA Zone Test');
      expect(res.body.manager.mobile).toMatch(/^\*+[0-9]{4}$/);
      expect(res.body.manager.mobile).toHaveLength(13); // +91XXXXXXXXXX
    });

    it('returns manager: null when no active Farmer Admin is assigned to the zone', async () => {
      const res = await request(app)
        .get(`/v1/admin/zones/${gudalurZoneId}`)
        .set('Authorization', `Bearer ${superAdminToken}`);
      expect(res.status).toBe(200);
      expect(res.body.manager).toBeNull();
    });

    it('FARMER_ADMIN: cross-scope read returns 404 NOT FOUND, never 403', async () => {
      // farmerAdminToken is assigned to kotagiriZoneId only
      // 1. Reading own zone succeeds (200)
      const ownRes = await request(app)
        .get(`/v1/admin/zones/${kotagiriZoneId}`)
        .set('Authorization', `Bearer ${farmerAdminToken}`);
      expect(ownRes.status).toBe(200);
      expect(ownRes.body.id).toBe(kotagiriZoneId);

      // 2. Reading out-of-scope zone (Ooty) returns 404 NOT_FOUND, NOT 403!
      const outOfScopeRes = await request(app)
        .get(`/v1/admin/zones/${ootyZoneId}`)
        .set('Authorization', `Bearer ${farmerAdminToken}`);
      expect(outOfScopeRes.status).toBe(404);
      expect(outOfScopeRes.body.code).toBe('NOT_FOUND');
    });
  });

  describe('BR-143: GET /v1/zones (Public List)', () => {
    it('returns 200 without authentication (security: [])', async () => {
      const res = await request(app).get('/v1/zones');
      expect(res.status).toBe(200);
      expect(Array.isArray(res.body)).toBe(true);
      expect(res.body.length).toBeGreaterThanOrEqual(4);
    });

    it('exposes only the minimum fields (id, name, warehouseTown) on every item and no sensitive data', async () => {
      const res = await request(app).get('/v1/zones');
      expect(res.status).toBe(200);
      expect(res.body.length).toBeGreaterThanOrEqual(4);

      for (const item of res.body) {
        expect(Object.keys(item).sort()).toEqual(['id', 'name', 'warehouseTown'].sort());
        expect(typeof item.id).toBe('string');
        expect(typeof item.name).toBe('string');
        expect(typeof item.warehouseTown).toBe('string');
        expect(item).not.toHaveProperty('code');
        expect(item).not.toHaveProperty('shortCode');
        expect(item).not.toHaveProperty('manager');
        expect(item).not.toHaveProperty('warehouseId');
        expect(item).not.toHaveProperty('taluks');
      }
    });

    it('returns all 4 canonical warehouse zones with their warehouse towns', async () => {
      const res = await request(app).get('/v1/zones');
      expect(res.status).toBe(200);

      const towns = res.body.map((z: { warehouseTown: string }) => z.warehouseTown);
      expect(towns).toContain('Udhagamandalam');
      expect(towns).toContain('Coonoor');
      expect(towns).toContain('Kotagiri');
      expect(towns).toContain('Gudalur');
    });
  });

  describe('BR-313: zone DTO district, updatedAt and farmAreaAcres', () => {
    const insertFarmerWithFarms = async (zoneId: string, areas: Array<string | null>, opts: { deleted?: boolean } = {}): Promise<string> => {
      const userId = newId();
      createdUserIds.push(userId);
      await pool.query(`INSERT INTO users (id, mobile, user_type, full_name, status) VALUES ($1, $2, 'FARMER', 'BR313 Farmer', 'ACTIVE')`, [userId, randomMobile()]);
      const fId = newId();
      createdFarmerIds.push(fId);
      await pool.query(
        `INSERT INTO farmers (id, user_id, tohfa_farmer_id, zone_id, deleted_at) VALUES ($1, $2, $3, $4, $5)`,
        [fId, userId, `TF-${fId.slice(0, 8)}`, zoneId, opts.deleted === true ? new Date() : null],
      );
      for (const [i, area] of areas.entries()) {
        await pool.query(`INSERT INTO farms (farmer_id, name, area_acres) VALUES ($1, $2, $3)`, [fId, `BR313 farm ${i}`, area]);
      }
      return fId;
    };
    const makeZone = async (withTaluk: boolean): Promise<string> => {
      const res = await request(app)
        .post('/v1/admin/zones')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          code: `Z-313-${newId().slice(0, 6).toUpperCase()}`,
          name: 'BR313 Zone',
          ...(withTaluk ? { taluks: [`Taluk313-${newId().slice(0, 6)}`] } : {}),
        });
      expect(res.status).toBe(201);
      createdZoneIds.push(res.body.id as string);
      return res.body.id as string;
    };

    it('BR-313: a zone with no taluks and no farms has district null and farmAreaAcres null; updatedAt is an ISO string', async () => {
      const id = await makeZone(false);
      const detail = await request(app).get(`/v1/admin/zones/${id}`).set('Authorization', `Bearer ${superAdminToken}`);
      expect(detail.status).toBe(200);
      expect(detail.body.district).toBeNull();
      expect(detail.body.farmAreaAcres).toBeNull();
      expect(new Date(detail.body.updatedAt as string).toISOString()).toBe(detail.body.updatedAt);
    });

    it('BR-313: farmAreaAcres is the exact SQL sum of live farms of live farmers in the zone, as a 2-decimal string, on list and detail', async () => {
      const id = await makeZone(true);
      const other = await makeZone(false);
      await insertFarmerWithFarms(id, ['1.250', '2.500', null]);
      await insertFarmerWithFarms(id, ['0.005']);
      await insertFarmerWithFarms(id, ['50.000'], { deleted: true }); // deleted farmer: not counted
      await insertFarmerWithFarms(other, ['7.000']); // another zone: not counted
      // a soft-deleted farm of a live farmer is not counted
      const farmerId = await insertFarmerWithFarms(id, []);
      await pool.query(`INSERT INTO farms (farmer_id, name, area_acres, deleted_at) VALUES ($1, 'sold', 9.000, now())`, [farmerId]);

      const list = await request(app).get('/v1/admin/zones?status=ALL').set('Authorization', `Bearer ${superAdminToken}`);
      const row = (list.body as Array<{ id: string; farmAreaAcres: string | null; district: string | null }>).find((z) => z.id === id)!;
      expect(row.farmAreaAcres).toBe('3.76'); // 1.250 + 2.500 + 0.005 = 3.755, rounded once at the end
      expect(row.district).toBe('The Nilgiris');
      const detail = await request(app).get(`/v1/admin/zones/${id}`).set('Authorization', `Bearer ${superAdminToken}`);
      expect(detail.body.farmAreaAcres).toBe('3.76');
      const otherRow = (list.body as Array<{ id: string; farmAreaAcres: string | null }>).find((z) => z.id === other)!;
      expect(otherRow.farmAreaAcres).toBe('7.00');
    });

    it('BR-313: updatedAt moves forward when the zone is edited; the audit row does not treat derived fields as edits', async () => {
      const id = await makeZone(false);
      const before = await request(app).get(`/v1/admin/zones/${id}`).set('Authorization', `Bearer ${superAdminToken}`);
      await new Promise((r) => setTimeout(r, 15));
      const patch = await request(app)
        .patch(`/v1/admin/zones/${id}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ description: 'edited for BR-313' });
      expect(patch.status).toBe(200);
      expect(new Date(patch.body.updatedAt as string).getTime()).toBeGreaterThan(new Date(before.body.updatedAt as string).getTime());
      const audit = await pool.query<{ changed_fields: string[] | null }>(
        `SELECT changed_fields FROM audit_log WHERE entity_type = 'zone' AND entity_id = $1 AND action_code = 'zone.update'`,
        [id],
      );
      expect(audit.rows[0]!.changed_fields).toEqual(['description']);
    });

    it('BR-313 / BR-108a: a FARMER_ADMIN gets farmAreaAcres only for its own zone; another zone is 404, never 403', async () => {
      const own = await request(app).get(`/v1/admin/zones/${kotagiriZoneId}`).set('Authorization', `Bearer ${farmerAdminToken}`);
      expect(own.status).toBe(200);
      expect(own.body).toHaveProperty('farmAreaAcres');
      const foreign = await request(app).get(`/v1/admin/zones/${ootyZoneId}`).set('Authorization', `Bearer ${farmerAdminToken}`);
      expect(foreign.status).toBe(404);
    });
  });

  describe('BR-240 (D10): Zones CRUD & Farmer Transfer', () => {
    it('allows SUPER_ADMIN & TOHFA_ADMIN to create/update zone, enforces taluk uniqueness (409), blocks deactivation with farmers (409), and transfers farmers with audit_log', async () => {
      const codeA = `Z-TST-${newId().slice(0, 6).toUpperCase()}`;
      const codeB = `Z-DST-${newId().slice(0, 6).toUpperCase()}`;
      const talukUnique = `Taluk-${newId().slice(0, 6)}`;

      // FARMER_ADMIN & MAIN_WH_ADMIN forbidden (403)
      const faDenied = await request(app)
        .post('/v1/admin/zones')
        .set('Authorization', `Bearer ${farmerAdminToken}`)
        .send({ code: codeA, name: 'Test Zone Denied' });
      expect(faDenied.status).toBe(403);

      const whDenied = await request(app)
        .post('/v1/admin/zones')
        .set('Authorization', `Bearer ${mainWhAdminToken}`)
        .send({ code: codeA, name: 'Test Zone Denied WH' });
      expect(whDenied.status).toBe(403);

      // SUPER_ADMIN creates source zone with warehouse and taluk
      const createA = await request(app)
        .post('/v1/admin/zones')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          code: codeA,
          name: 'Test Alpha Zone',
          warehouseId: ootyWarehouseId,
          description: 'Alpha test zone',
          taluks: [talukUnique],
        });
      expect(createA.status).toBe(201);
      const zoneAId = createA.body.id as string;
      createdZoneIds.push(zoneAId);
      expect(createA.body.taluks).toEqual([talukUnique]);

      // TOHFA_ADMIN tries duplicate taluk -> 409 CONFLICT
      const dupTaluk = await request(app)
        .post('/v1/admin/zones')
        .set('Authorization', `Bearer ${tohfaAdminToken}`)
        .send({
          code: codeB,
          name: 'Test Beta Zone',
          taluks: [talukUnique.toLowerCase()],
        });
      expect(dupTaluk.status).toBe(409);

      // TOHFA_ADMIN creates destination zone B
      const createB = await request(app)
        .post('/v1/admin/zones')
        .set('Authorization', `Bearer ${tohfaAdminToken}`)
        .send({
          code: codeB,
          name: 'Test Beta Zone',
          warehouseId: kotagiriWarehouseId,
          taluks: [`BetaTaluk-${newId().slice(0, 6)}`],
        });
      expect(createB.status).toBe(201);
      const zoneBId = createB.body.id as string;
      createdZoneIds.push(zoneBId);

      // Create farmer in Zone A
      const fUserId = newId();
      createdUserIds.push(fUserId);
      await pool.query(
        `INSERT INTO users (id, mobile, user_type, full_name, status) VALUES ($1, $2, 'FARMER', 'Zone Transfer Farmer', 'ACTIVE')`,
        [fUserId, randomMobile()],
      );
      const fId = newId();
      await pool.query(
        `INSERT INTO farmers (id, user_id, tohfa_farmer_id, zone_id, kyc_status, application_status)
         VALUES ($1, $2, $3, $4, 'VERIFIED', 'APPROVED')`,
        [fId, fUserId, `TF-${fId.slice(0, 6)}`, zoneAId],
      );

      // Deactivating Zone A while farmer is still assigned fails -> 409 CONFLICT with farmerCount
      const blockDeactivate = await request(app)
        .patch(`/v1/admin/zones/${zoneAId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ isActive: false });
      expect(blockDeactivate.status).toBe(409);
      expect(blockDeactivate.body.meta?.farmerCount).toBe(1);

      // Transfer farmer from Zone A -> Zone B
      const transfer = await request(app)
        .post(`/v1/admin/zones/${zoneAId}/transfer-farmers`)
        .set('Authorization', `Bearer ${tohfaAdminToken}`)
        .send({ targetZoneId: zoneBId, reason: 'Rebalancing warehouse coverage' });
      expect(transfer.status).toBe(200);
      expect(transfer.body.transferredCount).toBe(1);
      expect(transfer.body.transferredFarmerIds).toEqual([fId]);

      // Deactivating Zone A now succeeds (0 farmers remain)
      const okDeactivate = await request(app)
        .patch(`/v1/admin/zones/${zoneAId}`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ isActive: false, name: 'Test Alpha Retired' });
      expect(okDeactivate.status).toBe(200);
      expect(okDeactivate.body.isActive).toBe(false);
      expect(okDeactivate.body.name).toBe('Test Alpha Retired');

      // Audit rows recorded for zone create, transfer, update
      const auditRes = await pool.query<{ action_code: string }>(
        `SELECT action_code FROM audit_log WHERE entity_type = 'zone' AND entity_id = $1 ORDER BY created_at ASC`,
        [zoneAId],
      );
      expect(auditRes.rows.map((r) => r.action_code)).toEqual(['zone.create', 'zone.transfer_farmers', 'zone.update']);
    });
  });
});
