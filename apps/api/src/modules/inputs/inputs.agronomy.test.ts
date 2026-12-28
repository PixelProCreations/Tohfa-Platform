/**
 * BR-304: the approved-input master carries input type, default unit, PHI and N-P-K %, validated
 * like BR-56 (each 0-100, the three together at most 100); the farmer catalogue is APPROVED-only
 * and built from an explicit allow-list (PublicInput).
 *
 * HTTP against a migrated `*_test` database (migration 0255). Rows are committed, so every code
 * and name carries a fresh marker and reruns never collide.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { describeIfDatabase, newId } from '../../test/factories.js';

function randomMobile(): string {
  return `+917${Math.floor(100000000 + Math.random() * 899999999)}`;
}

/** Exactly the keys BR-304 rule 5 allows in a farmer item. */
const PUBLIC_INPUT_KEYS = [
  'id',
  'code',
  'name',
  'category',
  'subcategory',
  'farmingType',
  'manufacturer',
  'registrationId',
  'composition',
  'applicableCrops',
  'dosage',
  'applicationMethod',
  'inputType',
  'defaultUnit',
  'phiDays',
  'nitrogenPct',
  'phosphorusPct',
  'potassiumPct',
  'status',
  'createdAt',
  'updatedAt',
].sort();

describeIfDatabase('BR-304 approved-input agronomy fields and farmer allow-list (HTTP)', () => {
  let server: Server;
  let ready = false;

  const superAdminId = newId();
  const farmerUserId = newId();
  const farmerId = newId();

  const token = (userId: string, roleCode: RoleCode, extra: { farmerId?: string } = {}) =>
    signAccessToken({ sub: userId, roles: [{ code: roleCode }], farmerId: extra.farmerId ?? null, customerId: null });

  const sa = () => token(superAdminId, RoleCode.SUPER_ADMIN);
  const farmer = () => token(farmerUserId, RoleCode.FARMER, { farmerId });
  const freshCode = () => `AGR-${newId().slice(0, 8).toUpperCase()}`;

  const create = (body: Record<string, unknown>) =>
    request(server).post('/v1/admin/inputs').set('Authorization', `Bearer ${sa()}`).send(body);
  const patch = (id: string, body: Record<string, unknown>) =>
    request(server).patch(`/v1/admin/inputs/${id}`).set('Authorization', `Bearer ${sa()}`).send(body);
  const base = (code: string) => ({ code, name: `Agronomy ${code}`, category: 'Fertilizer', manufacturer: 'Nilgiris Bio Labs' });

  beforeAll(async () => {
    try {
      await pool.query('SELECT input_type, nitrogen_pct FROM approved_inputs LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);
    for (const [id, name, type] of [
      [superAdminId, 'SA Agronomy', 'ADMIN'],
      [farmerUserId, 'Farmer Agronomy', 'FARMER'],
    ] as const) {
      await pool.query(`INSERT INTO users (id, full_name, mobile, user_type, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`, [
        id,
        name,
        randomMobile(),
        type,
      ]);
    }
  });

  afterAll(() => {
    server?.close();
  });

  it('BR-304a: create and update round-trip input type, default unit, PHI and N-P-K; null clears them on PATCH', async (ctx) => {
    if (!ready) return ctx.skip();
    const code = freshCode();
    const created = await create({
      ...base(code),
      inputType: 'FERTILIZER',
      defaultUnit: 'KG',
      phiDays: 14,
      nitrogenPct: 10.5,
      phosphorusPct: 26,
      potassiumPct: 26.25,
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      inputType: 'FERTILIZER',
      defaultUnit: 'KG',
      phiDays: 14,
      nitrogenPct: 10.5,
      phosphorusPct: 26,
      potassiumPct: 26.25,
    });
    const id = created.body.id as string;

    const read = await request(server).get(`/v1/admin/inputs/${id}`).set('Authorization', `Bearer ${sa()}`);
    expect(read.status).toBe(200);
    // numeric(5,2) comes back from pg as a string: the API must send JSON numbers.
    expect(typeof read.body.nitrogenPct).toBe('number');
    expect(read.body).toMatchObject({ inputType: 'FERTILIZER', defaultUnit: 'KG', phiDays: 14, nitrogenPct: 10.5, potassiumPct: 26.25 });

    const changed = await patch(id, { inputType: 'MANURE', defaultUnit: 'TONNE', phiDays: 0, nitrogenPct: 2 });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ inputType: 'MANURE', defaultUnit: 'TONNE', phiDays: 0, nitrogenPct: 2, phosphorusPct: 26 });

    const cleared = await patch(id, {
      inputType: null,
      defaultUnit: null,
      phiDays: null,
      nitrogenPct: null,
      phosphorusPct: null,
      potassiumPct: null,
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({
      inputType: null,
      defaultUnit: null,
      phiDays: null,
      nitrogenPct: null,
      phosphorusPct: null,
      potassiumPct: null,
    });

    // A row created without them carries explicit nulls (every response carries the keys).
    const bare = await create(base(freshCode()));
    expect(bare.status).toBe(201);
    for (const k of ['inputType', 'defaultUnit', 'phiDays', 'nitrogenPct', 'phosphorusPct', 'potassiumPct']) {
      expect(bare.body).toHaveProperty(k, null);
    }

    // Values outside the column sets are refused by the schema.
    expect((await create({ ...base(freshCode()), inputType: 'HERBICIDE' })).status).toBe(422);
    expect((await create({ ...base(freshCode()), defaultUnit: 'POUND' })).status).toBe(422);
    expect((await create({ ...base(freshCode()), phiDays: 366 })).status).toBe(422);
    expect((await create({ ...base(freshCode()), phiDays: 1.5 })).status).toBe(422);
  });

  it('BR-304b: N+P+K above 100 or a percentage outside 0-100 is 422 on create and on PATCH (patched plus stored values), and nothing is written', async (ctx) => {
    if (!ready) return ctx.skip();
    const rowsWithCode = async (code: string) =>
      (await pool.query(`SELECT 1 FROM approved_inputs WHERE lower(code) = lower($1)`, [code])).rowCount;

    // Create: the total, and each value on its own.
    const overTotal = freshCode();
    const res = await create({ ...base(overTotal), nitrogenPct: 60, phosphorusPct: 30, potassiumPct: 20 });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(await rowsWithCode(overTotal)).toBe(0);

    // numeric(5,2): a third decimal would be rounded silently by the column, so it is refused.
    for (const bad of [{ nitrogenPct: 101 }, { phosphorusPct: -1 }, { potassiumPct: 100.01 }, { nitrogenPct: 10.555 }]) {
      const code = freshCode();
      expect((await create({ ...base(code), ...bad })).status).toBe(422);
      expect(await rowsWithCode(code)).toBe(0);
    }

    // Exactly 100 is allowed.
    expect((await create({ ...base(freshCode()), nitrogenPct: 50, phosphorusPct: 25, potassiumPct: 25 })).status).toBe(201);

    // PATCH: a single field that is fine on its own pushes the stored total over 100.
    const okCode = freshCode();
    const ok = await create({ ...base(okCode), nitrogenPct: 50, phosphorusPct: 20, potassiumPct: 10 });
    expect(ok.status).toBe(201);
    const id = ok.body.id as string;

    const breach = await patch(id, { potassiumPct: 40 });
    expect(breach.status).toBe(422);
    expect(breach.body.code).toBe('VALIDATION_FAILED');
    const after = await request(server).get(`/v1/admin/inputs/${id}`).set('Authorization', `Bearer ${sa()}`);
    expect(after.body).toMatchObject({ nitrogenPct: 50, phosphorusPct: 20, potassiumPct: 10 });
    const audits = await pool.query(`SELECT 1 FROM audit_log WHERE entity_type = 'approved_input' AND entity_id = $1 AND action_code = 'inputs.update'`, [id]);
    expect(audits.rowCount).toBe(0);

    expect((await patch(id, { nitrogenPct: 120 })).status).toBe(422);

    // Clearing one value makes room for another in the same PATCH.
    const room = await patch(id, { nitrogenPct: null, potassiumPct: 80 });
    expect(room.status).toBe(200);
    expect(room.body).toMatchObject({ nitrogenPct: null, phosphorusPct: 20, potassiumPct: 80 });
  });

  it('BR-304c: the farmer list and detail return APPROVED rows only, even with ?status=PENDING or ?status=INACTIVE', async (ctx) => {
    if (!ready) return ctx.skip();
    const marker = newId().slice(0, 8).toUpperCase();
    const mk = async (status: string, suffix: string) => {
      const r = await create({
        code: `VIS-${marker}-${suffix}`,
        name: `Visibility ${marker} ${suffix}`,
        category: 'Bio-Input',
        manufacturer: 'Kovai Bio',
        status,
      });
      expect(r.status).toBe(201);
      return r.body.id as string;
    };
    const approved = await mk('APPROVED', 'A');
    const pending = await mk('PENDING', 'P');
    const inactive = await mk('INACTIVE', 'I');

    for (const q of ['', '&status=PENDING', '&status=INACTIVE', '&status=APPROVED']) {
      const list = await request(server)
        .get(`/v1/inputs?search=${encodeURIComponent(`Visibility ${marker}`)}${q}`)
        .set('Authorization', `Bearer ${farmer()}`);
      expect(list.status).toBe(200);
      expect(list.body.items.map((i: { id: string }) => i.id)).toEqual([approved]);
    }

    expect((await request(server).get(`/v1/inputs/${approved}`).set('Authorization', `Bearer ${farmer()}`)).status).toBe(200);
    expect((await request(server).get(`/v1/inputs/${pending}`).set('Authorization', `Bearer ${farmer()}`)).status).toBe(404);
    expect((await request(server).get(`/v1/inputs/${inactive}`).set('Authorization', `Bearer ${farmer()}`)).status).toBe(404);
  });

  it('BR-304d: the farmer item has exactly the allow-listed keys (no referenceNote, statusReason, supportingDocs, approvedBy, createdBy)', async (ctx) => {
    if (!ready) return ctx.skip();
    const code = freshCode();
    const created = await create({
      ...base(code),
      status: 'APPROVED',
      inputType: 'BIO_INPUT',
      defaultUnit: 'LITRE',
      phiDays: 3,
      nitrogenPct: 1,
      referenceNote: 'internal lab note',
      statusReason: 'internal approval reason',
      supportingDocs: [{ storageKey: 'inputs/coa.pdf', fileName: 'coa.pdf', mimeType: 'application/pdf', sizeBytes: 1200 }],
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    // The admin keeps the documents and notes.
    expect(created.body.supportingDocs).toHaveLength(1);
    expect(created.body.referenceNote).toBe('internal lab note');

    const list = await request(server).get(`/v1/inputs?search=${encodeURIComponent(code)}`).set('Authorization', `Bearer ${farmer()}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    const detail = await request(server).get(`/v1/inputs/${id}`).set('Authorization', `Bearer ${farmer()}`);
    expect(detail.status).toBe(200);

    for (const item of [list.body.items[0], detail.body]) {
      expect(Object.keys(item).sort()).toEqual(PUBLIC_INPUT_KEYS);
      expect(item).toMatchObject({ inputType: 'BIO_INPUT', defaultUnit: 'LITRE', phiDays: 3, nitrogenPct: 1, phosphorusPct: null });
      expect(JSON.stringify(item)).not.toContain('internal');
      expect(JSON.stringify(item)).not.toContain('coa.pdf');
    }
  });
});
