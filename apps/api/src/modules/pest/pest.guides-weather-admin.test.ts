/**
 * BR-309 — treatment guides store the linked input, growing stage, frequency
 * and restrictions; guides are edited and retired; the farmer reads the active
 * guides of an active pest through an allow-list.
 *
 * BR-310 — admins write weather risk notes (static advisories, BR-38); the
 * farmer sees active notes inside their validity window only, without any
 * admin user id.
 *
 * Unit tests (fake repo) for the refusals that must happen before a write;
 * HTTP integration tests (describeIfDatabase) for permissions, round-trips,
 * audit rows and the farmer allow-lists.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
import { createPestAdminCatalogService } from './pest.admin-catalog.service.js';
import type { AdminWeatherRiskNote, PestAdminCatalogRepo } from './pest.admin-catalog.repo.js';
import { createWeatherRiskNoteBody, updateTreatmentGuideBody } from './pest.admin-catalog.schema.js';

// ---------------------------------------------------------------------------
// unit
// ---------------------------------------------------------------------------

const ADMIN_SCOPE = aScope({
  level: ScopeLevel.ALL,
  permission: 'pest.library.manage',
  roleCode: RoleCode.SUPER_ADMIN,
});

function strictRepo(overrides: Partial<PestAdminCatalogRepo>): PestAdminCatalogRepo {
  return new Proxy(overrides as PestAdminCatalogRepo, {
    get(target, prop: string) {
      const value = (target as unknown as Record<string, unknown>)[prop];
      if (value !== undefined) return value;
      return () => {
        throw new Error(`unexpected repo call: ${prop}`);
      };
    },
  });
}

const noDb = {} as Executor;
const runTx = async <T>(fn: (tx: Executor) => Promise<T>): Promise<T> => fn(noDb);

async function expectAppError(promise: Promise<unknown>, code: string, status: number): Promise<void> {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AppError);
  expect((err as AppError).code).toBe(code);
  expect((err as AppError).status).toBe(status);
}

function aNote(overrides: Partial<AdminWeatherRiskNote> = {}): AdminWeatherRiskNote {
  return {
    id: newId(),
    region: 'The Nilgiris',
    note: 'Heavy rain expected',
    riskLevel: 'High',
    validFrom: '2026-12-01',
    validUntil: '2026-12-31',
    isActive: true,
    createdBy: null,
    updatedBy: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

describe('BR-309 / BR-310 admin catalog service (unit)', () => {
  it('BR-309a: guide PATCH must carry at least one field and the four new fields are length-bounded', () => {
    expect(updateTreatmentGuideBody.safeParse({}).success).toBe(false);
    expect(updateTreatmentGuideBody.safeParse({ growingStage: null, frequency: null, restrictions: null, inputId: null }).success).toBe(true);
    expect(updateTreatmentGuideBody.safeParse({ growingStage: 'x'.repeat(121) }).success).toBe(false);
    expect(updateTreatmentGuideBody.safeParse({ frequency: 'x'.repeat(201) }).success).toBe(false);
    expect(updateTreatmentGuideBody.safeParse({ restrictions: 'x'.repeat(1001) }).success).toBe(false);
    expect(updateTreatmentGuideBody.safeParse({ title: null }).success).toBe(false);
  });

  it('BR-309a: an unknown inputId is 422 and nothing is inserted', async () => {
    const svc = createPestAdminCatalogService({
      db: noDb,
      runTx,
      repo: strictRepo({ liveInputExists: async () => false }),
    });
    await expectAppError(
      svc.createGuide(ADMIN_SCOPE, { title: 'Neem spray', method: 'organic', summary: 'Spray neem', applicationSteps: [], inputId: newId() }),
      'VALIDATION_FAILED',
      422,
    );
  });

  it('BR-310a: an inverted window is 422 on create and on the merged PATCH, and nothing is written', async () => {
    expect(createWeatherRiskNoteBody.safeParse({ region: 'R', note: 'N', validFrom: '2026-02-30' }).success).toBe(false);
    const existing = aNote({ validFrom: '2026-12-01', validUntil: '2026-12-31' });
    const svc = createPestAdminCatalogService({
      db: noDb,
      runTx,
      repo: strictRepo({ findWeatherNoteById: async (_db, id) => (id === existing.id ? existing : null) }),
    });
    await expectAppError(
      svc.createWeatherNote(ADMIN_SCOPE, { region: 'R', note: 'N', validFrom: '2026-12-10', validUntil: '2026-12-09' }),
      'VALIDATION_FAILED',
      422,
    );
    // Only validFrom is sent; it is checked against the stored validUntil.
    await expectAppError(svc.updateWeatherNote(ADMIN_SCOPE, existing.id, { validFrom: '2027-01-01' }), 'VALIDATION_FAILED', 422);
    await expectAppError(svc.updateWeatherNote(ADMIN_SCOPE, newId(), { note: 'x' }), 'NOT_FOUND', 404);
  });
});

// ---------------------------------------------------------------------------
// integration
// ---------------------------------------------------------------------------

function randomMobile(): string {
  return `+917${Math.floor(100000000 + Math.random() * 899999999)}`;
}

const FARMER_GUIDE_KEYS = [
  'id', 'pestId', 'cropId', 'cropName', 'title', 'method', 'summary', 'dosage', 'applicationSteps', 'phiDays',
  'safetyNotes', 'inputId', 'inputName', 'growingStage', 'frequency', 'restrictions', 'createdAt',
].sort();

const FARMER_NOTE_KEYS = ['id', 'region', 'note', 'riskLevel', 'validFrom', 'validUntil', 'createdAt', 'updatedAt'].sort();

describeIfDatabase('BR-309 / BR-310 treatment guides + weather notes HTTP (integration)', () => {
  let server: Server;
  let ready = false;
  const run = newId().slice(0, 8);

  const superAdminId = newId();
  const farmerUserId = newId();
  const farmerId = newId();
  const cleanup = {
    guideIds: [] as string[],
    pestIds: [] as string[],
    inputIds: [] as string[],
    noteIds: [] as string[],
    userIds: [superAdminId, farmerUserId],
  };
  let saToken = '';
  let farmerToken = '';

  const sa = () => `Bearer ${saToken}`;
  const farmer = () => `Bearer ${farmerToken}`;

  async function insertInput(status: 'APPROVED' | 'PENDING', name: string): Promise<string> {
    const id = newId();
    await pool.query(
      `INSERT INTO approved_inputs (id, code, name, category, manufacturer, status) VALUES ($1, $2, $3, 'Biopesticide', 'BR309 Labs', $4)`,
      [id, `BR309-${id.slice(0, 8)}`, name, status],
    );
    cleanup.inputIds.push(id);
    return id;
  }

  async function insertPest(name: string): Promise<string> {
    const id = newId();
    await pool.query(`INSERT INTO pest_library (id, name, category, risk_level) VALUES ($1, $2, 'Pest', 'High')`, [id, name]);
    cleanup.pestIds.push(id);
    return id;
  }

  async function createGuide(body: Record<string, unknown>) {
    const res = await request(server).post('/v1/admin/treatment-guides').set('Authorization', sa()).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    cleanup.guideIds.push(res.body.id);
    return res.body as Record<string, unknown> & { id: string };
  }

  async function createNote(body: Record<string, unknown>) {
    const res = await request(server).post('/v1/admin/weather-risk-notes').set('Authorization', sa()).send(body);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    cleanup.noteIds.push(res.body.id);
    return res.body as Record<string, unknown> & { id: string };
  }

  async function sqlDate(offsetDays: number): Promise<string> {
    const res = await pool.query<{ d: string }>(`SELECT (CURRENT_DATE + $1::int)::text AS d`, [offsetDays]);
    return res.rows[0]!.d;
  }

  beforeAll(async () => {
    try {
      await pool.query('SELECT input_id, growing_stage FROM treatment_guides LIMIT 0');
      await pool.query('SELECT is_active, updated_by FROM weather_risk_notes LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);
    await pool.query(
      `INSERT INTO users (id, full_name, mobile, user_type, status) VALUES
         ($1, 'BR309 Super Admin', $2, 'ADMIN', 'ACTIVE'),
         ($3, 'BR309 Farmer', $4, 'FARMER', 'ACTIVE')`,
      [superAdminId, randomMobile(), farmerUserId, randomMobile()],
    );
    saToken = signAccessToken({ sub: superAdminId, roles: [{ code: RoleCode.SUPER_ADMIN }], farmerId: null, customerId: null });
    farmerToken = signAccessToken({ sub: farmerUserId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null });
  });

  afterAll(async () => {
    if (!ready) return;
    server?.close();
    await pool.query(`DELETE FROM treatment_guides WHERE id = ANY($1::uuid[])`, [cleanup.guideIds]).catch(() => undefined);
    await pool.query(`DELETE FROM pest_library WHERE id = ANY($1::uuid[])`, [cleanup.pestIds]).catch(() => undefined);
    await pool.query(`DELETE FROM approved_inputs WHERE id = ANY($1::uuid[])`, [cleanup.inputIds]).catch(() => undefined);
    await pool.query(`DELETE FROM weather_risk_notes WHERE id = ANY($1::uuid[])`, [cleanup.noteIds]).catch(() => undefined);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [cleanup.userIds]).catch(() => undefined);
  });

  it('BR-309a: the four fields round-trip on create, list and PATCH; an unknown inputId is 422', async (ctx) => {
    if (!ready) return ctx.skip();
    const pestId = await insertPest(`BR309a Pest ${run}`);
    const inputId = await insertInput('APPROVED', `BR309a Neem ${run}`);

    const guide = await createGuide({
      pestId,
      title: 'Neem oil spray',
      method: 'organic',
      summary: 'Spray neem oil at dusk',
      inputId,
      growingStage: 'Vegetative',
      frequency: 'Every 7 days',
      restrictions: 'Not within 3 days of harvest',
    });
    expect(guide).toMatchObject({
      inputId,
      growingStage: 'Vegetative',
      frequency: 'Every 7 days',
      restrictions: 'Not within 3 days of harvest',
      isActive: true,
      createdBy: superAdminId,
      updatedBy: null,
    });

    const list = await request(server).get('/v1/admin/treatment-guides').query({ pestId }).set('Authorization', sa());
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id: guide.id, inputId, growingStage: 'Vegetative', frequency: 'Every 7 days' });

    const patched = await request(server)
      .patch(`/v1/admin/treatment-guides/${guide.id}`)
      .set('Authorization', sa())
      .send({ growingStage: null, frequency: 'Every 10 days', restrictions: null, inputId: null, dosage: '5 ml/L' });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body).toMatchObject({
      id: guide.id,
      growingStage: null,
      frequency: 'Every 10 days',
      restrictions: null,
      inputId: null,
      dosage: '5 ml/L',
      title: 'Neem oil spray',
      updatedBy: superAdminId,
    });
    expect(patched.body.updatedAt).toEqual(expect.any(String));

    const badCreate = await request(server)
      .post('/v1/admin/treatment-guides')
      .set('Authorization', sa())
      .send({ title: 'Bad input', method: 'organic', summary: 'Nope nope', inputId: newId() });
    expect(badCreate.status).toBe(422);
    expect(badCreate.body.code).toBe('VALIDATION_FAILED');
    const badPatch = await request(server)
      .patch(`/v1/admin/treatment-guides/${guide.id}`)
      .set('Authorization', sa())
      .send({ inputId: newId() });
    expect(badPatch.status).toBe(422);

    const unknown = await request(server)
      .patch(`/v1/admin/treatment-guides/${newId()}`)
      .set('Authorization', sa())
      .send({ title: 'Whatever' });
    expect(unknown.status).toBe(404);
  });

  it('BR-309b: PATCH isActive false hides the guide from the farmer endpoint and the default admin list; audit rows written', async (ctx) => {
    if (!ready) return ctx.skip();
    const pestId = await insertPest(`BR309b Pest ${run}`);
    const guide = await createGuide({ pestId, title: 'Sticky traps', method: 'cultural', summary: 'Hang yellow sticky traps' });

    const farmerIds = async () =>
      (await request(server).get(`/v1/pest-library/${pestId}/treatment-guides`).set('Authorization', farmer())).body.items.map(
        (g: { id: string }) => g.id,
      );
    expect(await farmerIds()).toEqual([guide.id]);

    const retire = await request(server)
      .patch(`/v1/admin/treatment-guides/${guide.id}`)
      .set('Authorization', sa())
      .send({ isActive: false });
    expect(retire.status).toBe(200);
    expect(retire.body.isActive).toBe(false);

    expect(await farmerIds()).toEqual([]);
    const defaultList = await request(server).get('/v1/admin/treatment-guides').query({ pestId }).set('Authorization', sa());
    expect(defaultList.body.items).toEqual([]);
    const allList = await request(server)
      .get('/v1/admin/treatment-guides')
      .query({ pestId, includeInactive: 'true' })
      .set('Authorization', sa());
    expect(allList.body.items.map((g: { id: string; isActive: boolean }) => [g.id, g.isActive])).toEqual([[guide.id, false]]);

    const audit = await pool.query<{ action_code: string; actor_id: string }>(
      `SELECT action_code, actor_id FROM audit_log WHERE entity_type = 'treatment_guide' AND entity_id = $1 ORDER BY created_at`,
      [guide.id],
    );
    expect(audit.rows.map((r) => r.action_code)).toEqual(['pest.library.manage', 'treatment_guide.update']);
    expect(audit.rows.every((r) => r.actor_id === superAdminId)).toBe(true);
  });

  it('BR-309c: the farmer endpoint returns active guides of an active pest with allow-listed keys only; retired pest 404; inputName null for a non-approved input', async (ctx) => {
    if (!ready) return ctx.skip();
    const pestId = await insertPest(`BR309c Pest ${run}`);
    const approvedName = `BR309c Approved ${run}`;
    const approved = await insertInput('APPROVED', approvedName);
    const pending = await insertInput('PENDING', `BR309c Pending ${run}`);
    const g1 = await createGuide({ pestId, title: 'Approved product', method: 'biological', summary: 'Use the approved product', inputId: approved, frequency: 'Weekly' });
    const g2 = await createGuide({ pestId, title: 'Pending product', method: 'biological', summary: 'Use the pending product', inputId: pending });

    const res = await request(server).get(`/v1/pest-library/${pestId}/treatment-guides`).set('Authorization', farmer());
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(2);
    for (const item of res.body.items) {
      expect(Object.keys(item).sort()).toEqual(FARMER_GUIDE_KEYS);
    }
    const byId = new Map(res.body.items.map((g: { id: string }) => [g.id, g]));
    expect(byId.get(g1.id)).toMatchObject({ inputId: approved, inputName: approvedName, frequency: 'Weekly', pestId });
    expect(byId.get(g2.id)).toMatchObject({ inputId: pending, inputName: null });

    // An admin is not a farmer reader of this endpoint.
    expect((await request(server).get(`/v1/pest-library/${pestId}/treatment-guides`).set('Authorization', sa())).status).toBe(403);

    expect((await request(server).get(`/v1/pest-library/${newId()}/treatment-guides`).set('Authorization', farmer())).status).toBe(404);
    await request(server).patch(`/v1/admin/pest-library/${pestId}`).set('Authorization', sa()).send({ isActive: false }).expect(200);
    expect((await request(server).get(`/v1/pest-library/${pestId}/treatment-guides`).set('Authorization', farmer())).status).toBe(404);
  });

  it('BR-310a: admin create and PATCH round-trip; inverted window 422; audit rows written; a farmer gets 403 on the admin routes', async (ctx) => {
    if (!ready) return ctx.skip();
    const region = `BR310a Region ${run}`;
    const note = await createNote({ region, note: 'Heavy rain this week', riskLevel: 'High', validFrom: '2026-12-01', validUntil: '2026-12-31' });
    expect(note).toMatchObject({
      region,
      note: 'Heavy rain this week',
      riskLevel: 'High',
      validFrom: '2026-12-01',
      validUntil: '2026-12-31',
      isActive: true,
      createdBy: superAdminId,
      updatedBy: null,
    });

    const patched = await request(server)
      .patch(`/v1/admin/weather-risk-notes/${note.id}`)
      .set('Authorization', sa())
      .send({ note: 'Rain easing', riskLevel: null, validUntil: null });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body).toMatchObject({ id: note.id, note: 'Rain easing', riskLevel: null, validFrom: '2026-12-01', validUntil: null, updatedBy: superAdminId });

    const inverted = await request(server)
      .post('/v1/admin/weather-risk-notes')
      .set('Authorization', sa())
      .send({ region, note: 'Inverted', validFrom: '2026-12-10', validUntil: '2026-12-01' });
    expect(inverted.status).toBe(422);
    const invertedPatch = await request(server)
      .patch(`/v1/admin/weather-risk-notes/${note.id}`)
      .set('Authorization', sa())
      .send({ validUntil: '2026-11-30' });
    expect(invertedPatch.status).toBe(422);
    expect(
      (await request(server).patch(`/v1/admin/weather-risk-notes/${newId()}`).set('Authorization', sa()).send({ note: 'x' })).status,
    ).toBe(404);
    expect((await request(server).patch(`/v1/admin/weather-risk-notes/${note.id}`).set('Authorization', sa()).send({})).status).toBe(422);

    const audit = await pool.query<{ action_code: string }>(
      `SELECT action_code FROM audit_log WHERE entity_type = 'weather_risk_note' AND entity_id = $1 ORDER BY created_at`,
      [note.id],
    );
    expect(audit.rows.map((r) => r.action_code)).toEqual(['weather_risk_note.create', 'weather_risk_note.update']);

    // Admin list: newest first, retired included.
    const second = await createNote({ region, note: 'Frost warning' });
    await request(server).patch(`/v1/admin/weather-risk-notes/${second.id}`).set('Authorization', sa()).send({ isActive: false }).expect(200);
    const list = await request(server).get('/v1/admin/weather-risk-notes').set('Authorization', sa());
    expect(list.status).toBe(200);
    const mine = list.body.items.filter((n: { region: string }) => n.region === region);
    expect(mine.map((n: { id: string; isActive: boolean }) => [n.id, n.isActive])).toEqual([
      [second.id, false],
      [note.id, true],
    ]);

    expect((await request(server).get('/v1/admin/weather-risk-notes').set('Authorization', farmer())).status).toBe(403);
    expect((await request(server).post('/v1/admin/weather-risk-notes').set('Authorization', farmer()).send({ region, note: 'x' })).status).toBe(403);
    expect((await request(server).patch(`/v1/admin/weather-risk-notes/${note.id}`).set('Authorization', farmer()).send({ note: 'x' })).status).toBe(403);
  });

  it('BR-310b: the farmer list shows an active in-window note and hides a retired, an expired and a future one; allow-listed keys only', async (ctx) => {
    if (!ready) return ctx.skip();
    const region = `BR310b Region ${run}`;
    const today = await sqlDate(0);
    const active = await createNote({ region, note: 'Active today', validFrom: today, validUntil: today });
    const retired = await createNote({ region, note: 'Retired' });
    await request(server).patch(`/v1/admin/weather-risk-notes/${retired.id}`).set('Authorization', sa()).send({ isActive: false }).expect(200);
    await createNote({ region, note: 'Expired', validUntil: await sqlDate(-1) });
    await createNote({ region, note: 'Future', validFrom: await sqlDate(1) });

    const res = await request(server).get('/v1/weather-risk-notes').set('Authorization', farmer());
    expect(res.status).toBe(200);
    const mine = res.body.items.filter((n: { region: string }) => n.region === region);
    expect(mine.map((n: { id: string }) => n.id)).toEqual([active.id]);
    for (const item of res.body.items) {
      expect(Object.keys(item).sort()).toEqual(FARMER_NOTE_KEYS);
    }
  });
});
