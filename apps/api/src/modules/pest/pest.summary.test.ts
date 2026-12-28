/**
 * BR-312 — the admin "Inputs & Pest Management" home shows exact pest and guide counts and the
 * latest pest records from one summary read (GET /admin/pest-library/summary, pest.library.view).
 */
import type { Server } from 'node:http';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool, type Executor } from '../../db/pool.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { adminPestLibraryRouter } from './pest.admin-catalog.js';
import type { PestAdminCatalogRepo, PestSummary } from './pest.admin-catalog.repo.js';
import { pestSummaryResponse } from './pest.admin-catalog.schema.js';
import { createPestAdminCatalogService } from './pest.admin-catalog.service.js';

const noDb = {} as Executor;

describe('BR-312 pest summary (unit)', () => {
  it('BR-312f: the service returns the repo summary and reads it once, from the injected executor', async () => {
    const summary: PestSummary = {
      pests: 12,
      guides: 5,
      recentPests: [
        { id: newId(), name: 'Aphids', category: 'Pest', riskLevel: 'High', cropCount: 3, updatedAt: '2026-12-16T05:00:00.000Z' },
      ],
    };
    const calls: Executor[] = [];
    const repo = {
      summary: async (db: Executor) => {
        calls.push(db);
        return summary;
      },
    } as unknown as PestAdminCatalogRepo;
    const svc = createPestAdminCatalogService({ repo, db: noDb });

    const out = await svc.summary();

    expect(out).toEqual(summary);
    expect(calls).toEqual([noDb]);
    expect(pestSummaryResponse.safeParse(out).success).toBe(true);
  });

  it('BR-312g: the pest summary schema is strict and counts are integers', () => {
    const base = { pests: 0, guides: 0, recentPests: [] };
    expect(pestSummaryResponse.safeParse(base).success).toBe(true);
    expect(pestSummaryResponse.safeParse({ ...base, extra: true }).success).toBe(false);
    expect(pestSummaryResponse.safeParse({ ...base, pests: 2.5 }).success).toBe(false);
  });

  it('BR-312h: GET /summary is registered before GET /:id on the pest library router', () => {
    const paths = (adminPestLibraryRouter.stack as unknown as Array<{ route?: { path: string; methods: Record<string, boolean> } }>)
      .filter((l) => l.route?.methods['get'])
      .map((l) => l.route!.path);
    expect(paths).toContain('/summary');
    expect(paths.indexOf('/summary')).toBeLessThan(paths.indexOf('/:id'));
  });
});

describeIfDatabase('BR-312 pest summary HTTP', () => {
  let server: Server;
  let ready = false;
  const superAdminId = newId();
  const customerId = newId();
  const token = (userId: string, roleCode: RoleCode) =>
    signAccessToken({ sub: userId, roles: [{ code: roleCode }], farmerId: null, customerId: null });
  const pestIds: string[] = [];
  const guideIds: string[] = [];

  beforeAll(async () => {
    try {
      await pool.query('SELECT 1 FROM pest_library LIMIT 0');
      ready = true;
    } catch {
      return;
    }
    server = createApp().listen(0);
    for (const [id, name, type] of [
      [superAdminId, 'SA PestSum', 'ADMIN'],
      [customerId, 'Cust PestSum', 'CUSTOMER'],
    ] as const) {
      await pool.query(
        `INSERT INTO users (id, full_name, mobile, user_type, status) VALUES ($1, $2, $3, $4, 'ACTIVE')`,
        [id, name, `+917${Math.floor(100000000 + Math.random() * 899999999)}`, type],
      );
    }
  });

  afterAll(async () => {
    server?.close();
    if (!ready) return;
    if (guideIds.length > 0) await pool.query(`DELETE FROM treatment_guides WHERE id = ANY($1::uuid[])`, [guideIds]);
    if (pestIds.length > 0) await pool.query(`DELETE FROM pest_library WHERE id = ANY($1::uuid[])`, [pestIds]);
  });

  it('BR-312i: counts only active pests and guides and lists the latest active pests first', async (ctx) => {
    if (!ready) return ctx.skip();
    const sa = token(superAdminId, RoleCode.SUPER_ADMIN);
    const get = async () => request(server).get('/v1/admin/pest-library/summary').set('Authorization', `Bearer ${sa}`);
    const before = (await get()).body;

    const stamp = newId().slice(0, 6);
    const mkPest = async (name: string, active: boolean, ahead: string): Promise<string> => {
      const id = newId();
      await pool.query(
        `INSERT INTO pest_library (id, name, category, risk_level, is_active, created_at, updated_at)
         VALUES ($1, $2, 'Pest', 'Medium', $3, now() + $4::interval, now() + $4::interval)`,
        [id, name, active, ahead],
      );
      pestIds.push(id);
      return id;
    };
    const newer = await mkPest(`SumPest New ${stamp}`, true, '5 hours');
    await mkPest(`SumPest Old ${stamp}`, true, '4 hours');
    await mkPest(`SumPest Retired ${stamp}`, false, '8 hours');
    for (const active of [true, false]) {
      const id = newId();
      await pool.query(
        `INSERT INTO treatment_guides (id, pest_library_id, title, method, summary, is_active)
         VALUES ($1, $2, $3, 'organic', 'x', $4)`,
        [id, newer, `SumGuide ${active} ${stamp}`, active],
      );
      guideIds.push(id);
    }

    const res = await get();
    expect(res.status).toBe(200);
    expect(pestSummaryResponse.safeParse(res.body).success).toBe(true);
    expect(res.body.pests).toBe(before.pests + 2);
    expect(res.body.guides).toBe(before.guides + 1);
    expect(res.body.recentPests.map((p: { name: string }) => p.name)).toEqual([
      `SumPest New ${stamp}`,
      `SumPest Old ${stamp}`,
    ]);
  });

  it('BR-312j: a customer (no pest.library.view) gets 403, no token gets 401', async (ctx) => {
    if (!ready) return ctx.skip();
    expect((await request(server).get('/v1/admin/pest-library/summary')).status).toBe(401);
    expect(
      (
        await request(server)
          .get('/v1/admin/pest-library/summary')
          .set('Authorization', `Bearer ${token(customerId, RoleCode.CUSTOMER)}`)
      ).status,
    ).toBe(403);
  });
});
