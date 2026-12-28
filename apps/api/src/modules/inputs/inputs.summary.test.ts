/**
 * BR-312 — the admin "Inputs & Pest Management" home shows exact catalogue counts and the latest
 * rows from one summary read, not totals counted client-side from a limited page.
 *
 * Two layers: unit tests against a mocked repo (no I/O), and an HTTP integration block that only
 * runs when DATABASE_URL points at a scratch database.
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { adminInputsRouter } from './inputs.routes.js';
import { inputsRepo } from './inputs.repo.js';
import { inputsSummaryResponse } from './inputs.schema.js';
import { inputsService } from './inputs.service.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('BR-312 inputs summary (unit)', () => {
  it('BR-312a: the service returns the repo counts as integers and the latest rows untouched', async () => {
    const recent = [
      { id: newId(), code: 'INP-1', name: 'Neem Cake', status: 'APPROVED' as const, updatedAt: '2026-12-16T05:00:00.000Z' },
      { id: newId(), code: 'REQ-2', name: 'Panchagavya', status: 'PENDING' as const, updatedAt: '2026-12-15T05:00:00.000Z' },
    ];
    const spy = vi.spyOn(inputsRepo, 'summary').mockResolvedValue({
      total: 7,
      approved: 4,
      pending: 2,
      inactive: 1,
      recent,
      latestPending: { id: recent[1]!.id, name: 'Panchagavya', createdAt: '2026-12-14T05:00:00.000Z' },
    });

    const out = await inputsService.summaryAdmin();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(out.total).toBe(7);
    expect(out.approved + out.pending + out.inactive).toBe(out.total);
    expect(out.recent).toEqual(recent);
    expect(out.latestPending?.name).toBe('Panchagavya');
    // The response must satisfy the documented (strict) schema.
    expect(inputsSummaryResponse.safeParse(out).success).toBe(true);
  });

  it('BR-312b: the response schema is strict: no admin-only column (referenceNote, createdBy) can ride along', () => {
    const base = { total: 0, approved: 0, pending: 0, inactive: 0, recent: [], latestPending: null };
    expect(inputsSummaryResponse.safeParse(base).success).toBe(true);
    expect(inputsSummaryResponse.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(
      inputsSummaryResponse.safeParse({
        ...base,
        recent: [{ id: newId(), code: 'A', name: 'B', status: 'APPROVED', updatedAt: 'x', referenceNote: 'secret' }],
      }).success,
    ).toBe(false);
    expect(inputsSummaryResponse.safeParse({ ...base, total: 1.5 }).success).toBe(false);
  });

  it('BR-312c: GET /summary is registered before GET /:id so it is not read as an id', () => {
    const paths = (adminInputsRouter.stack as unknown as Array<{ route?: { path: string; methods: Record<string, boolean> } }>)
      .filter((l) => l.route?.methods['get'])
      .map((l) => l.route!.path);
    expect(paths).toContain('/summary');
    expect(paths.indexOf('/summary')).toBeLessThan(paths.indexOf('/:id'));
  });
});

describeIfDatabase('BR-312 inputs summary HTTP', () => {
  let server: Server;
  let ready = false;
  const superAdminId = newId();
  const customerId = newId();
  const token = (userId: string, roleCode: RoleCode) =>
    signAccessToken({ sub: userId, roles: [{ code: roleCode }], farmerId: null, customerId: null });
  const seeded: string[] = [];

  beforeAll(async () => {
    try {
      await pool.query('SELECT 1 FROM approved_inputs LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);
    for (const [id, name, type] of [
      [superAdminId, 'SA Summary', 'ADMIN'],
      [customerId, 'Cust Summary', 'CUSTOMER'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, full_name, mobile, user_type, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [id, name, `+917${Math.floor(100000000 + Math.random() * 899999999)}`, type],
      );
    }
  });

  afterAll(async () => {
    server?.close();
    if (ready && seeded.length > 0) {
      await pool.query(`DELETE FROM approved_inputs WHERE id = ANY($1::uuid[])`, [seeded]);
    }
  });

  async function insert(
    name: string,
    status: 'APPROVED' | 'PENDING' | 'INACTIVE',
    opts: { deleted?: boolean; updatedAhead?: string } = {},
  ): Promise<string> {
    const id = newId();
    const code = `SUM-${id.slice(0, 8).toUpperCase()}`;
    await pool.query(
      `INSERT INTO approved_inputs (id, code, name, category, manufacturer, status, deleted_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, ${opts.deleted ? 'now()' : 'NULL'}, now() + $7::interval)`,
      [id, code, name, status === 'PENDING' ? null : 'Bio', status === 'PENDING' ? null : 'Lab', status, opts.updatedAhead ?? '0 seconds'],
    );
    seeded.push(id);
    return id;
  }

  it('BR-312d: counts every live row by status, ignores deleted rows, lists the 2 latest by updated_at', async (ctx) => {
    if (!ready) return ctx.skip();
    const sa = token(superAdminId, RoleCode.SUPER_ADMIN);
    const before = (await request(server).get('/v1/admin/inputs/summary').set('Authorization', `Bearer ${sa}`)).body;

    const stamp = newId().slice(0, 6);
    await insert(`Sum A ${stamp}`, 'APPROVED', { updatedAhead: '2 hours' });
    await insert(`Sum P ${stamp}`, 'PENDING', { updatedAhead: '3 hours' });
    await insert(`Sum I ${stamp}`, 'INACTIVE', { updatedAhead: '1 hour' });
    await insert(`Sum D ${stamp}`, 'APPROVED', { deleted: true, updatedAhead: '9 hours' });

    const res = await request(server).get('/v1/admin/inputs/summary').set('Authorization', `Bearer ${sa}`);
    expect(res.status).toBe(200);
    expect(inputsSummaryResponse.safeParse(res.body).success).toBe(true);
    expect(res.body.total).toBe(before.total + 3);
    expect(res.body.approved).toBe(before.approved + 1);
    expect(res.body.pending).toBe(before.pending + 1);
    expect(res.body.inactive).toBe(before.inactive + 1);
    expect(res.body.recent).toHaveLength(2);
    expect(res.body.recent.map((r: { name: string }) => r.name)).toEqual([`Sum P ${stamp}`, `Sum A ${stamp}`]);
    expect(res.body.latestPending.name).toBe(`Sum P ${stamp}`);
  });

  it('BR-312e: a customer (no inputs.catalog.view) gets 403, no token gets 401', async (ctx) => {
    if (!ready) return ctx.skip();
    expect((await request(server).get('/v1/admin/inputs/summary')).status).toBe(401);
    expect(
      (await request(server).get('/v1/admin/inputs/summary').set('Authorization', `Bearer ${token(customerId, RoleCode.CUSTOMER)}`)).status,
    ).toBe(403);
  });
});
