/**
 * BR-307: per-crop reference values (ideal soil pH range, recommended N/P/K in kg of nutrient per
 * hectare per crop cycle) that an admin sets on the crop master.
 *
 * Unit tests run the service against an in-memory repo. The PostgreSQL tests go through the real
 * app over HTTP, so they COMMIT rows: every crop they touch is a fresh one (insertCrop), and
 * `requireTestDatabaseName` refuses to run against anything not named *test*.
 */
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import type { Executor } from '../../db/pool.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import {
  ensureStandardUsers,
  insertCrop,
  requireDatabaseTables,
  requireTestDatabaseName,
} from '../../test/dbFixtures.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import type {
  CropReferenceValuesRecord,
  CropReferenceValuesRepo,
} from './crop-reference-values.repo.js';
import { cropReferenceValuesPutBody } from './crop-reference-values.schema.js';
import { createCropReferenceValuesService } from './crop-reference-values.service.js';

const CROP = '60000000-0000-4000-8000-000000000001';
const DELETED_CROP = '60000000-0000-4000-8000-000000000002';

const VALID = {
  soilPhMin: 6.0,
  soilPhMax: 7.5,
  nKgPerHa: 40,
  pKgPerHa: 20.25,
  kKgPerHa: 30.5,
  note: 'Split N into two doses.',
} as const;

const ALL_NULL = {
  soilPhMin: null,
  soilPhMax: null,
  nKgPerHa: null,
  pKgPerHa: null,
  kKgPerHa: null,
  note: null,
} as const;

const RESPONSE_KEYS = [
  'cropId', 'soilPhMin', 'soilPhMax', 'nKgPerHa', 'pKgPerHa', 'kKgPerHa', 'note', 'updatedBy', 'updatedAt',
].sort();

function adminScope(): ResolvedScope {
  return aScope({
    level: ScopeLevel.ALL,
    roleCode: RoleCode.TOHFA_ADMIN,
    permission: 'admin.crop_taxonomy.manage',
    userId: IDS.userTohfaAdmin,
  });
}

interface FakeState {
  rows: Map<string, CropReferenceValuesRecord>;
  upserts: Array<{ executor: Executor; cropId: string }>;
  /** Every query the fake transaction saw (writeAuditLog's INSERT lands here). */
  txQueries: Array<{ sql: string; params: unknown[] }>;
  /** Every query the non-transactional executor saw: a write must never land here. */
  dbQueries: string[];
}

function createContext() {
  const state: FakeState = { rows: new Map(), upserts: [], txQueries: [], dbQueries: [] };
  const tx: Executor = {
    query: async (sql: string, params?: unknown[]) => {
      state.txQueries.push({ sql, params: params ?? [] });
      return { rows: [{ id: newId() }], rowCount: 1 } as never;
    },
  };
  const db: Executor = {
    query: async (sql: string) => {
      state.dbQueries.push(sql);
      return { rows: [], rowCount: 0 } as never;
    },
  };
  const repo: CropReferenceValuesRepo = {
    async findLiveCrop(_executor, cropId) {
      return cropId === CROP;
    },
    async find(_executor, cropId) {
      const row = state.rows.get(cropId);
      return row === undefined ? null : { ...row };
    },
    async upsert(executor, cropId, values, updatedBy) {
      state.upserts.push({ executor, cropId });
      const row: CropReferenceValuesRecord = { cropId, ...values, updatedBy, updatedAt: new Date().toISOString() };
      state.rows.set(cropId, row);
      return { ...row };
    },
  };
  const service = createCropReferenceValuesService({ repo, db, runTx: async (fn) => fn(tx) });
  return { state, service, tx, db };
}

async function expectAppError(promise: Promise<unknown>, code: string, status: number): Promise<void> {
  await expect(promise).rejects.toMatchObject({ name: 'AppError', code, status });
}

const auditInserts = (state: FakeState) => state.txQueries.filter((q) => q.sql.includes('INSERT INTO audit_log'));

describe('Crop reference values (BR-307)', () => {
  it('BR-307a: PUT then GET round-trips the values; all nulls clears them; a crop without values reads as nulls', async () => {
    const { service } = createContext();
    const scope = adminScope();

    const empty = await service.get(scope, CROP);
    expect(Object.keys(empty).sort()).toEqual(RESPONSE_KEYS);
    expect(empty).toEqual({ cropId: CROP, ...ALL_NULL, updatedBy: null, updatedAt: null });

    const saved = await service.set(scope, CROP, { ...VALID });
    expect(saved).toMatchObject({ cropId: CROP, ...VALID, updatedBy: IDS.userTohfaAdmin });
    expect(await service.get(scope, CROP)).toMatchObject({ cropId: CROP, ...VALID });

    const cleared = await service.set(scope, CROP, { ...ALL_NULL });
    expect(cleared).toMatchObject({ cropId: CROP, ...ALL_NULL });
    expect(await service.get(scope, CROP)).toMatchObject({ cropId: CROP, ...ALL_NULL });
  });

  it('BR-307a: an unknown or soft-deleted crop is 404 on GET and PUT, and nothing is written', async () => {
    const { service, state } = createContext();
    for (const id of [newId(), DELETED_CROP]) {
      await expectAppError(service.get(adminScope(), id), 'NOT_FOUND', 404);
      await expectAppError(service.set(adminScope(), id, { ...VALID }), 'NOT_FOUND', 404);
    }
    expect(state.upserts).toHaveLength(0);
    expect(auditInserts(state)).toHaveLength(0);
  });

  it('BR-307b: the schema refuses pH above 14 or below 0, more than one pH decimal, a negative or over-limit N/P/K, more than two N/P/K decimals, a long note, a missing or extra key', () => {
    const bad: Array<Record<string, unknown>> = [
      { ...VALID, soilPhMax: 14.1 },
      { ...VALID, soilPhMin: -0.1 },
      { ...VALID, soilPhMin: 6.25 },
      { ...VALID, nKgPerHa: -1 },
      { ...VALID, pKgPerHa: 1_000_000 },
      { ...VALID, kKgPerHa: 1.234 },
      { ...VALID, note: 'x'.repeat(2001) },
      { ...VALID, note: '   ' },
      { ...VALID, nKgPerHa: '40' },
      { ...VALID, extra: 1 },
    ];
    const { note: _note, ...missingNote } = VALID;
    bad.push(missingNote);
    for (const body of bad) {
      expect(cropReferenceValuesPutBody.safeParse(body).success, JSON.stringify(body).slice(0, 80)).toBe(false);
    }
    expect(cropReferenceValuesPutBody.safeParse({ ...VALID }).success).toBe(true);
    expect(cropReferenceValuesPutBody.safeParse({ ...ALL_NULL }).success).toBe(true);
    expect(cropReferenceValuesPutBody.safeParse({ ...VALID, soilPhMin: 0, soilPhMax: 14, nKgPerHa: 999_999.99 }).success).toBe(true);
    // The schema trims the note.
    expect(cropReferenceValuesPutBody.parse({ ...VALID, note: '  keep  ' }).note).toBe('keep');
  });

  it('BR-307b: pH min above max, or one pH without the other, is 422 and nothing is written', async () => {
    const { service, state } = createContext();
    const cases = [
      { ...VALID, soilPhMin: 7.6, soilPhMax: 7.5 },
      { ...VALID, soilPhMin: 6.0, soilPhMax: null },
      { ...VALID, soilPhMin: null, soilPhMax: 7.0 },
    ];
    for (const body of cases) {
      await expectAppError(service.set(adminScope(), CROP, body), 'VALIDATION_FAILED', 422);
    }
    expect(state.upserts).toHaveLength(0);
    expect(auditInserts(state)).toHaveLength(0);
    expect(state.rows.size).toBe(0);
    // min == max is a valid (narrow) range.
    await expect(service.set(adminScope(), CROP, { ...VALID, soilPhMin: 6.5, soilPhMax: 6.5 })).resolves.toMatchObject({ soilPhMin: 6.5 });
  });

  it('BR-307c: the PUT writes its crop_master.reference_values.set audit row (before and after) on the same transaction as the upsert', async () => {
    const { service, state, tx } = createContext();
    await service.set(adminScope(), CROP, { ...VALID });
    await service.set(adminScope(), CROP, { ...VALID, nKgPerHa: 55 });

    expect(state.upserts.map((u) => u.executor)).toEqual([tx, tx]);
    expect(state.dbQueries).toHaveLength(0);
    const audits = auditInserts(state);
    expect(audits).toHaveLength(2);
    const second = audits[1]!.params;
    expect(second).toContain('crop_master.reference_values.set');
    expect(second).toContain('crop_master');
    expect(second).toContain(CROP);
    const json = second.filter((p): p is string => typeof p === 'string' && p.startsWith('{'));
    const [before, after] = json.map((p) => JSON.parse(p) as Record<string, unknown>);
    expect(before).toMatchObject({ nKgPerHa: 40 });
    expect(after).toMatchObject({ nKgPerHa: 55 });
  });
});

// ---------------------------------------------------------------------------
// PostgreSQL, through the real app
// ---------------------------------------------------------------------------

describeIfDatabase('Crop reference values over HTTP (BR-307, PostgreSQL)', () => {
  let ready = false;

  beforeAll(async () => {
    ready = await requireDatabaseTables('crop_master', 'crop_reference_values', 'audit_log');
    if (!ready) return;
    const { pool } = await import('../../db/pool.js');
    await requireTestDatabaseName(pool);
    await ensureStandardUsers(pool, 'userTohfaAdmin', 'userSuperAdmin');
  });

  const token = (role: RoleCode, sub: string, extra: { farmerId?: string } = {}): string =>
    signAccessToken({ sub, roles: [{ code: role }], customerId: null, farmerId: extra.farmerId ?? null });
  const tohfaAdmin = () => ({ Authorization: `Bearer ${token(RoleCode.TOHFA_ADMIN, IDS.userTohfaAdmin)}` });
  const superAdmin = () => ({ Authorization: `Bearer ${token(RoleCode.SUPER_ADMIN, IDS.userSuperAdmin)}` });

  async function freshCrop(): Promise<string> {
    const { pool } = await import('../../db/pool.js');
    return insertCrop(pool);
  }

  it('BR-307a (PostgreSQL): PUT then GET round-trips as JSON numbers; all nulls clears; no values reads as nulls; unknown and deleted crops are 404', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const cropId = await freshCrop();
    const path = `/v1/admin/crop-master/${cropId}/reference-values`;

    const empty = await request(app).get(path).set(tohfaAdmin());
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ cropId, ...ALL_NULL, updatedBy: null, updatedAt: null });

    const put = await request(app).put(path).set(tohfaAdmin()).send(VALID);
    expect(put.status).toBe(200);
    expect(Object.keys(put.body as object).sort()).toEqual(RESPONSE_KEYS);
    expect(put.body).toMatchObject({ cropId, ...VALID, updatedBy: IDS.userTohfaAdmin });
    expect(typeof put.body.updatedAt).toBe('string');

    const got = await request(app).get(path).set(superAdmin());
    expect(got.status).toBe(200);
    expect(got.body).toEqual(put.body);
    expect(typeof got.body.soilPhMin).toBe('number');
    expect(typeof got.body.nKgPerHa).toBe('number');

    const cleared = await request(app).put(path).set(superAdmin()).send(ALL_NULL);
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ cropId, ...ALL_NULL, updatedBy: IDS.userSuperAdmin });
    expect((await request(app).get(path).set(tohfaAdmin())).body).toMatchObject({ cropId, ...ALL_NULL });

    const unknown = `/v1/admin/crop-master/${newId()}/reference-values`;
    expect((await request(app).get(unknown).set(tohfaAdmin())).status).toBe(404);
    expect((await request(app).put(unknown).set(tohfaAdmin()).send(VALID)).status).toBe(404);

    const { pool } = await import('../../db/pool.js');
    const deleted = await freshCrop();
    await pool.query('UPDATE crop_master SET deleted_at = now() WHERE id = $1', [deleted]);
    const deletedPath = `/v1/admin/crop-master/${deleted}/reference-values`;
    expect((await request(app).get(deletedPath).set(tohfaAdmin())).status).toBe(404);
    expect((await request(app).put(deletedPath).set(tohfaAdmin()).send(VALID)).status).toBe(404);
    const none = await pool.query('SELECT 1 FROM crop_reference_values WHERE crop_id = $1', [deleted]);
    expect(none.rowCount).toBe(0);
  });

  it('BR-307b (PostgreSQL): pH min above max, pH above 14, one pH without the other and a negative N are 422 VALIDATION_FAILED and nothing is written', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const { pool } = await import('../../db/pool.js');
    const cropId = await freshCrop();
    const path = `/v1/admin/crop-master/${cropId}/reference-values`;

    for (const body of [
      { ...VALID, soilPhMin: 7.6, soilPhMax: 7.5 },
      { ...VALID, soilPhMax: 14.5 },
      { ...VALID, soilPhMax: null },
      { ...VALID, nKgPerHa: -5 },
    ]) {
      const res = await request(app).put(path).set(tohfaAdmin()).send(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    }
    expect((await pool.query('SELECT 1 FROM crop_reference_values WHERE crop_id = $1', [cropId])).rowCount).toBe(0);
    const audits = await pool.query(
      `SELECT 1 FROM audit_log WHERE entity_id = $1 AND action_code = 'crop_master.reference_values.set'`,
      [cropId],
    );
    expect(audits.rowCount).toBe(0);
  });

  it('BR-307c (PostgreSQL): a Farmer Admin and a farmer get 403 on both admin routes; the PUT writes its audit row in the same transaction', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const { pool } = await import('../../db/pool.js');
    const cropId = await freshCrop();
    const path = `/v1/admin/crop-master/${cropId}/reference-values`;

    for (const auth of [
      { Authorization: `Bearer ${token(RoleCode.FARMER_ADMIN, IDS.userFarmerAdmin)}` },
      { Authorization: `Bearer ${token(RoleCode.FARMER, IDS.userFarmer, { farmerId: IDS.farmer })}` },
    ]) {
      expect((await request(app).get(path).set(auth)).status).toBe(403);
      expect((await request(app).put(path).set(auth).send(VALID)).status).toBe(403);
    }
    expect((await pool.query('SELECT 1 FROM crop_reference_values WHERE crop_id = $1', [cropId])).rowCount).toBe(0);

    expect((await request(app).put(path).set(tohfaAdmin()).send(VALID)).status).toBe(200);
    expect((await request(app).put(path).set(tohfaAdmin()).send({ ...VALID, kKgPerHa: 12 })).status).toBe(200);

    const audit = await pool.query<{ xmin: string; actor_id: string; before: Record<string, unknown>; after: Record<string, unknown> }>(
      `SELECT xmin::text AS xmin, actor_id, before, after
         FROM audit_log
        WHERE entity_type = 'crop_master' AND entity_id = $1 AND action_code = 'crop_master.reference_values.set'
        ORDER BY created_at DESC, id DESC`,
      [cropId],
    );
    expect(audit.rowCount).toBe(2);
    const latest = audit.rows[0]!;
    expect(latest.actor_id).toBe(IDS.userTohfaAdmin);
    expect(latest.before).toMatchObject({ kKgPerHa: 30.5 });
    expect(latest.after).toMatchObject({ kKgPerHa: 12 });
    // Rows written by one transaction carry that transaction's id as xmin: the upserted row and
    // its audit row having the same xmin proves they were committed together.
    const row = await pool.query<{ xmin: string }>('SELECT xmin::text AS xmin FROM crop_reference_values WHERE crop_id = $1', [cropId]);
    expect(row.rows[0]!.xmin).toBe(latest.xmin);
  });

  it('BR-307e (PostgreSQL): GET /farmers/me/crop-master carries no reference values, even for a crop that has them', async (ctx) => {
    if (!ready) ctx.skip();
    const app = createApp();
    const cropId = await freshCrop();
    expect((await request(app).put(`/v1/admin/crop-master/${cropId}/reference-values`).set(tohfaAdmin()).send(VALID)).status).toBe(200);

    const res = await request(app)
      .get('/v1/farmers/me/crop-master')
      .set({ Authorization: `Bearer ${token(RoleCode.FARMER, IDS.userFarmer, { farmerId: IDS.farmer })}` });
    expect(res.status).toBe(200);
    const items = res.body.items as Array<Record<string, unknown>>;
    const mine = items.find((i) => i.id === cropId);
    expect(mine).toBeDefined();
    const forbidden = ['reference', 'referenceValues', 'soilPhMin', 'soilPhMax', 'nKgPerHa', 'pKgPerHa', 'kKgPerHa', 'note', 'updatedBy'];
    for (const item of items) {
      for (const key of forbidden) expect(Object.keys(item)).not.toContain(key);
    }
    expect(JSON.stringify(res.body)).not.toContain('Split N into two doses.');
  });
});
