/**
 * BR-305: a farmer can request a missing input. The request is a PENDING approved_inputs row
 * (`created_by` = the farmer, a generated `REQ-` code) that only a Super Admin or Tohfa Admin can
 * approve, and that must be completed (category, manufacturer) before it can leave PENDING.
 *
 * HTTP against a migrated `*_test` database (migrations 0206, 0255). Rows are committed, so every
 * name carries a fresh marker and reruns never collide.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { RoleCode, ScopeLevel } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import type * as AuditLogModule from '../../audit/auditLog.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { aScope, describeIfDatabase, newId } from '../../test/factories.js';
import { inputsService } from './inputs.service.js';

// BR-305e: make the audit write fail on demand, to prove the request row rolls back with it.
const auditFault = vi.hoisted(() => ({ failOn: null as string | null }));
vi.mock('../../audit/auditLog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof AuditLogModule>();
  return {
    ...actual,
    writeAuditLog: async (...args: Parameters<typeof actual.writeAuditLog>) => {
      if (auditFault.failOn !== null && args[1].actionCode === auditFault.failOn) {
        throw new Error('simulated audit_log failure');
      }
      return actual.writeAuditLog(...args);
    },
  };
});

function randomMobile(): string {
  return `+917${Math.floor(100000000 + Math.random() * 899999999)}`;
}

const SUGGESTION_KEYS = ['code', 'createdAt', 'id', 'inputType', 'name', 'status'];

describeIfDatabase('BR-305 farmer input requests (HTTP)', () => {
  let server: Server;
  let ready = false;

  const superAdminId = newId();
  const tohfaAdminId = newId();
  const farmerAdminId = newId();
  const farmerUserId = newId();
  const farmerId = newId();
  const otherFarmerUserId = newId();
  const otherFarmerId = newId();
  const customerUserId = newId();

  const token = (userId: string, roleCode: RoleCode, extra: { farmerId?: string; customerId?: string } = {}) =>
    signAccessToken({
      sub: userId,
      roles: [{ code: roleCode }],
      farmerId: extra.farmerId ?? null,
      customerId: extra.customerId ?? null,
    });

  const sa = () => token(superAdminId, RoleCode.SUPER_ADMIN);
  const ta = () => token(tohfaAdminId, RoleCode.TOHFA_ADMIN);
  // A Farmer Admin is zone-scoped: without a zone the scope check refuses every read.
  const fa = () =>
    signAccessToken({ sub: farmerAdminId, roles: [{ code: RoleCode.FARMER_ADMIN, zoneId: newId() }], farmerId: null, customerId: null });
  const farmer = () => token(farmerUserId, RoleCode.FARMER, { farmerId });
  const otherFarmer = () => token(otherFarmerUserId, RoleCode.FARMER, { farmerId: otherFarmerId });
  const customer = () => token(customerUserId, RoleCode.CUSTOMER, { customerId: newId() });

  const suggest = (t: string, body: Record<string, unknown>) =>
    request(server).post('/v1/inputs/suggestions').set('Authorization', `Bearer ${t}`).send(body);
  const freshName = (label: string) => `${label} ${newId().slice(0, 8)}`;

  beforeAll(async () => {
    try {
      await pool.query('SELECT input_type FROM approved_inputs LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);
    for (const [id, name, type] of [
      [superAdminId, 'SA Suggest', 'ADMIN'],
      [tohfaAdminId, 'TA Suggest', 'ADMIN'],
      [farmerAdminId, 'FA Suggest', 'ADMIN'],
      [farmerUserId, 'Farmer Suggest', 'FARMER'],
      [otherFarmerUserId, 'Other Farmer Suggest', 'FARMER'],
      [customerUserId, 'Customer Suggest', 'CUSTOMER'],
    ] as const) {
      await pool.query(`INSERT INTO users (id, full_name, mobile, user_type, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`, [
        id,
        name,
        randomMobile(),
        type,
      ]);
    }
  });

  afterEach(() => {
    auditFault.failOn = null;
  });

  afterAll(() => {
    server?.close();
  });

  it('BR-305a: a farmer request creates a PENDING row owned by the farmer with a REQ- code, listed for admins (Farmer Admin too) and not in the farmer catalogue', async (ctx) => {
    if (!ready) return ctx.skip();
    const name = freshName('Panchagavya');
    const res = await suggest(farmer(), {
      name,
      inputType: 'BIO_INPUT',
      manufacturer: 'Local cooperative',
      composition: 'Cow dung, urine, milk, curd, ghee',
      note: 'Used widely in Kotagiri',
    });
    expect(res.status).toBe(201);
    expect(Object.keys(res.body).sort()).toEqual(SUGGESTION_KEYS);
    expect(res.body).toMatchObject({ name, inputType: 'BIO_INPUT', status: 'PENDING' });
    expect(res.body.code).toMatch(/^REQ-[0-9A-F]{8}$/);
    const id = res.body.id as string;

    const row = await pool.query<{
      status: string;
      created_by: string;
      updated_by: string;
      approved_by: string | null;
      reference_note: string | null;
      category: string | null;
      manufacturer: string | null;
      composition: string | null;
      input_type: string | null;
    }>(
      `SELECT status, created_by, updated_by, approved_by, reference_note, category, manufacturer, composition, input_type
         FROM approved_inputs WHERE id = $1`,
      [id],
    );
    expect(row.rows[0]).toEqual({
      status: 'PENDING',
      created_by: farmerUserId,
      updated_by: farmerUserId,
      approved_by: null,
      reference_note: 'Used widely in Kotagiri',
      category: null,
      manufacturer: 'Local cooperative',
      composition: 'Cow dung, urine, milk, curd, ghee',
      input_type: 'BIO_INPUT',
    });

    // The minimal request: a name only.
    const minimal = await suggest(farmer(), { name: freshName('Jeevamrutham') });
    expect(minimal.status).toBe(201);
    expect(minimal.body.inputType).toBeNull();

    for (const t of [sa(), fa()]) {
      const adminList = await request(server)
        .get(`/v1/admin/inputs?status=PENDING&search=${encodeURIComponent(name)}`)
        .set('Authorization', `Bearer ${t}`);
      expect(adminList.status).toBe(200);
      expect(adminList.body.items).toHaveLength(1);
      expect(adminList.body.items[0]).toMatchObject({ id, category: null, createdBy: farmerUserId, referenceNote: 'Used widely in Kotagiri' });
    }

    const farmerCatalogue = await request(server)
      .get(`/v1/inputs?search=${encodeURIComponent(name)}&status=PENDING`)
      .set('Authorization', `Bearer ${farmer()}`);
    expect(farmerCatalogue.status).toBe(200);
    expect(farmerCatalogue.body.items).toEqual([]);
    expect((await request(server).get(`/v1/inputs/${id}`).set('Authorization', `Bearer ${farmer()}`)).status).toBe(404);
  });

  it('BR-305b: farmers and Farmer Admins cannot approve (403); Tohfa Admin approves; leaving PENDING without category or manufacturer is 422', async (ctx) => {
    if (!ready) return ctx.skip();
    const name = freshName('Fish amino acid');
    const created = await suggest(farmer(), { name, inputType: 'FERTILIZER' });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const patch = (t: string, body: Record<string, unknown>) =>
      request(server).patch(`/v1/admin/inputs/${id}`).set('Authorization', `Bearer ${t}`).send(body);
    const statusOf = async () => (await pool.query<{ status: string }>(`SELECT status FROM approved_inputs WHERE id = $1`, [id])).rows[0]!.status;

    for (const t of [farmer(), fa()]) {
      expect((await patch(t, { status: 'APPROVED', category: 'Fertilizer', manufacturer: 'X' })).status).toBe(403);
    }
    expect(await statusOf()).toBe('PENDING');

    const noCategory = await patch(ta(), { status: 'APPROVED' });
    expect(noCategory.status).toBe(422);
    expect(noCategory.body.code).toBe('VALIDATION_FAILED');
    expect(Object.keys(noCategory.body.errors ?? {}).join(',')).toContain('category');

    const noManufacturer = await patch(ta(), { status: 'APPROVED', category: 'Fertilizer' });
    expect(noManufacturer.status).toBe(422);
    expect(Object.keys(noManufacturer.body.errors ?? {}).join(',')).toContain('manufacturer');

    // Rejecting to INACTIVE needs a complete row too.
    expect((await patch(ta(), { status: 'INACTIVE', statusReason: 'Not certified' })).status).toBe(422);
    expect(await statusOf()).toBe('PENDING');
    // Nothing was written by the refused patches.
    const untouched = await pool.query(`SELECT category FROM approved_inputs WHERE id = $1`, [id]);
    expect(untouched.rows[0]).toEqual({ category: null });

    // A PENDING row may be edited while still incomplete.
    expect((await patch(ta(), { composition: 'Fermented fish and jaggery' })).status).toBe(200);

    const approved = await patch(ta(), { status: 'APPROVED', category: 'Fertilizer', manufacturer: 'Farm-made' });
    expect(approved.status).toBe(200);
    expect(approved.body).toMatchObject({ status: 'APPROVED', approvedBy: tohfaAdminId, category: 'Fertilizer', manufacturer: 'Farm-made' });

    const catalogue = await request(server).get(`/v1/inputs/${id}`).set('Authorization', `Bearer ${farmer()}`);
    expect(catalogue.status).toBe(200);
    expect(catalogue.body.name).toBe(name);
  });

  it('BR-305c: a duplicate name (case and surrounding spaces ignored) is 409; an unknown body key such as status is 422', async (ctx) => {
    if (!ready) return ctx.skip();
    const name = freshName('Neem seed kernel extract');
    expect((await suggest(farmer(), { name })).status).toBe(201);

    // The same name from another farmer, in another case, padded.
    const dup = await suggest(otherFarmer(), { name: `  ${name.toUpperCase()}  ` });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('CONFLICT');

    // A name an admin already put in the catalogue (any status) is a duplicate too.
    const adminName = freshName('Admin listed');
    expect(
      (
        await request(server)
          .post('/v1/admin/inputs')
          .set('Authorization', `Bearer ${sa()}`)
          .send({ code: `DUP-${newId().slice(0, 8)}`, name: adminName, category: 'Bio-Input', manufacturer: 'Kovai Bio', status: 'INACTIVE' })
      ).status,
    ).toBe(201);
    expect((await suggest(farmer(), { name: adminName.toLowerCase() })).status).toBe(409);

    const before = (await pool.query(`SELECT count(*)::int AS n FROM approved_inputs`)).rows[0].n as number;
    expect((await suggest(farmer(), { name: freshName('Sneaky'), status: 'APPROVED' })).status).toBe(422);
    expect((await suggest(farmer(), { name: freshName('Sneaky'), category: 'Fertilizer' })).status).toBe(422);
    expect((await suggest(farmer(), { name: 'x' })).status).toBe(422);
    expect((await suggest(farmer(), {})).status).toBe(422);
    expect((await suggest(farmer(), { name: freshName('Bad type'), inputType: 'HERBICIDE' })).status).toBe(422);
    const after = (await pool.query(`SELECT count(*)::int AS n FROM approved_inputs`)).rows[0].n as number;
    expect(after).toBe(before);
  });

  it("BR-305d: GET /inputs/suggestions lists only the caller's requests, allow-listed, newest first; admins and customers get 403 on both routes", async (ctx) => {
    if (!ready) return ctx.skip();
    const mine1 = await suggest(farmer(), { name: freshName('Mine one'), note: 'secret farmer note' });
    const mine2 = await suggest(farmer(), { name: freshName('Mine two'), inputType: 'MANURE' });
    const theirs = await suggest(otherFarmer(), { name: freshName('Theirs') });
    for (const r of [mine1, mine2, theirs]) expect(r.status).toBe(201);

    const list = await request(server).get('/v1/inputs/suggestions').set('Authorization', `Bearer ${farmer()}`);
    expect(list.status).toBe(200);
    expect(Object.keys(list.body)).toEqual(['items']);
    const ids = list.body.items.map((i: { id: string }) => i.id);
    expect(ids).toContain(mine1.body.id);
    expect(ids).toContain(mine2.body.id);
    expect(ids).not.toContain(theirs.body.id);
    expect(ids.indexOf(mine2.body.id)).toBeLessThan(ids.indexOf(mine1.body.id));
    for (const item of list.body.items) expect(Object.keys(item).sort()).toEqual(SUGGESTION_KEYS);
    expect(JSON.stringify(list.body)).not.toContain('secret farmer note');

    // The admin's reason never reaches the farmer, even after a rejection.
    await request(server)
      .patch(`/v1/admin/inputs/${mine2.body.id as string}`)
      .set('Authorization', `Bearer ${ta()}`)
      .send({ status: 'INACTIVE', statusReason: 'internal rejection reason', category: 'Manure', manufacturer: 'Unknown' });
    const afterReject = await request(server).get('/v1/inputs/suggestions').set('Authorization', `Bearer ${farmer()}`);
    expect(afterReject.body.items.find((i: { id: string }) => i.id === mine2.body.id)).toMatchObject({ status: 'INACTIVE' });
    expect(JSON.stringify(afterReject.body)).not.toContain('internal rejection reason');

    // A farmer with no requests gets an empty list, not an error.
    const lonely = token(newId(), RoleCode.FARMER, { farmerId: newId() });
    const empty = await request(server).get('/v1/inputs/suggestions').set('Authorization', `Bearer ${lonely}`);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ items: [] });

    for (const t of [sa(), ta(), fa(), customer()]) {
      expect((await request(server).get('/v1/inputs/suggestions').set('Authorization', `Bearer ${t}`)).status).toBe(403);
      expect((await suggest(t, { name: freshName('Admin try') })).status).toBe(403);
    }
    expect((await request(server).get('/v1/inputs/suggestions')).status).toBe(401);
  });

  it('BR-305e: the request writes an inputs.suggest audit row in the same transaction (an audit failure leaves no row)', async (ctx) => {
    if (!ready) return ctx.skip();
    const name = freshName('Audited request');
    const res = await suggest(farmer(), { name, inputType: 'OTHER' });
    expect(res.status).toBe(201);
    const audit = await pool.query<{ action_code: string; actor_id: string; actor_role: string; after: { status?: string } }>(
      `SELECT action_code, actor_id, actor_role, after FROM audit_log WHERE entity_type = 'approved_input' AND entity_id = $1`,
      [res.body.id],
    );
    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0]).toMatchObject({ action_code: 'inputs.suggest', actor_id: farmerUserId, actor_role: RoleCode.FARMER });
    expect(audit.rows[0]!.after).toMatchObject({ status: 'PENDING' });

    // Same transaction: when the audit insert fails the request row is rolled back.
    auditFault.failOn = 'inputs.suggest';
    const lost = freshName('Rolled back request');
    const scope = aScope({ level: ScopeLevel.OWN, roleCode: RoleCode.FARMER, permission: 'inputs.catalog.suggest', farmerId, userId: farmerUserId });
    await expect(inputsService.suggest(scope, { name: lost })).rejects.toThrow('simulated audit_log failure');
    const leftover = await pool.query(`SELECT 1 FROM approved_inputs WHERE name = $1`, [lost]);
    expect(leftover.rowCount).toBe(0);
  });
});
