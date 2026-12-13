/**
 * BR-302 against PostgreSQL: the farmer profile save and the email code flow, on real SQL.
 *
 * The service reads through the shared pool and opens its own transactions, so this file cannot
 * run inside one rolled-back transaction: it COMMITS one fixture farmer (plus one other user that
 * holds a "taken" address) in beforeAll and removes exactly those rows, their codes and their audit
 * rows in afterAll. Each test resets the farmer's email state first.
 *
 * Gated on DATABASE_URL like every other integration test; refuses any database whose name does
 * not contain "test" (requireTestDatabaseName), and src/test/dbSafety.ts refuses non-local hosts.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import express, { type Express } from 'express';
import request from 'supertest';
import type { Pool } from 'pg';
import { RoleCode } from '@tohfa/shared-types';
import type { Actor } from '../../auth/requireAuth.js';
import { InMemoryBlobStorage } from '../../storage/blobStorage.js';
import { aScope, describeIfDatabase, IDS, newId } from '../../test/factories.js';
import { ensureStandardUsers, randomMobile, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { istDateOf } from '../warehouses/market-state.js';
import { farmerApplicationsRepo } from './farmer-applications.repo.js';
import { createFarmerApplicationsService, type FarmerApplicationsService } from './farmer-applications.service.js';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

describeIfDatabase('BR-302: farmer profile + email code flow against PostgreSQL', () => {
  let pool: Pool;
  let ready = false;
  let service: FarmerApplicationsService;
  let app: Express;
  let farmerToken = '';
  const sent: Array<{ email: string; code: string }> = [];
  // The service's clock follows real time (the code rows' created_at is the database's now()),
  // shifted only where a test needs to step past the resend cooldown.
  const clock = { offsetMs: 0 };

  const userId = newId();
  const farmerId = newId();
  const otherUserId = newId();
  const tag = farmerId.slice(0, 8);
  const OLD = `old-${tag}@example.test`;
  const NEW = `new-${tag}@example.test`;
  const TAKEN = `taken-${tag}@example.test`;
  const actor: Actor = { userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null };

  beforeAll(async () => {
    ready = await requireDatabaseTables('users', 'farmers', 'farmer_email_verifications', 'audit_log');
    if (!ready) return;
    pool = (await import('../../db/pool.js')).pool;
    await requireTestDatabaseName(pool);
    const col = await pool.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'farmers' AND column_name = 'verified_email'`,
    );
    if (col.rowCount !== 1) throw new Error('farmers.verified_email is missing: apply migration 0254 to this test database.');

    await ensureStandardUsers(pool, 'userSuperAdmin');
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status, email) VALUES ($1, $2, 'BR-302 Farmer', 'FARMER', 'ACTIVE', $3)`,
      [userId, randomMobile(), OLD],
    );
    await pool.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
      farmerId,
      userId,
      `TOHFA-BR302-${tag}`,
    ]);
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status, email) VALUES ($1, $2, 'BR-302 Other', 'CUSTOMER', 'ACTIVE', $3)`,
      [otherUserId, randomMobile(), TAKEN],
    );

    service = createFarmerApplicationsService(farmerApplicationsRepo, undefined, {
      uploads: { findById: async () => null },
      photoStorage: new InMemoryBlobStorage(),
      emailConfigured: () => true,
      sendEmailOtp: async (email, code) => {
        sent.push({ email, code });
      },
      exposeDevEmailOtp: false,
      now: () => new Date(Date.now() + clock.offsetMs),
    });

    const [{ farmerApplicationsRouter }, { signAccessToken }, { errorHandler, notFoundHandler }] = await Promise.all([
      import('./farmer-applications.routes.js'),
      import('../../auth/jwt.js'),
      import('../../http/errorHandler.js'),
    ]);
    app = express();
    app.use(express.json());
    app.use('/v1/farmers', farmerApplicationsRouter);
    app.use(notFoundHandler);
    app.use(errorHandler);
    farmerToken = signAccessToken({ sub: userId, roles: [{ code: RoleCode.FARMER }], farmerId, customerId: null });
  });

  afterAll(async () => {
    if (!ready) return;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Disables the append-only audit_log trigger and the FK triggers for this cleanup only, as
      // the other committed-fixture cleanups do; every referencing row is removed explicitly.
      await client.query('SET LOCAL session_replication_role = replica');
      await client.query(`DELETE FROM farmer_email_verifications WHERE farmer_id = $1`, [farmerId]);
      await client.query(`DELETE FROM audit_log WHERE entity_id = $1 OR actor_id = ANY($2::uuid[])`, [
        farmerId,
        [userId, otherUserId],
      ]);
      await client.query(`DELETE FROM farmers WHERE id = $1`, [farmerId]);
      await client.query(`DELETE FROM user_roles WHERE user_id = ANY($1::uuid[])`, [[userId, otherUserId]]);
      await client.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[userId, otherUserId]]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  /** Back to: email OLD, verified for OLD, no codes (so no cooldown), real-time clock. */
  beforeEach(async () => {
    if (!ready) return;
    sent.length = 0;
    clock.offsetMs = 0;
    await pool.query(`DELETE FROM farmer_email_verifications WHERE farmer_id = $1`, [farmerId]);
    await pool.query(`UPDATE users SET email = $2, full_name = 'BR-302 Farmer' WHERE id = $1`, [userId, OLD]);
    await pool.query(`UPDATE farmers SET verified_email = $2, email_verified_at = now(), dob = NULL WHERE id = $1`, [
      farmerId,
      OLD,
    ]);
  });

  async function state() {
    const { rows } = await pool.query<{ email: string | null; full_name: string; verified_email: string | null }>(
      `SELECT u.email, u.full_name, f.verified_email FROM farmers f JOIN users u ON u.id = f.user_id WHERE f.id = $1`,
      [farmerId],
    );
    return rows[0]!;
  }

  async function auditCount(actionCode: string): Promise<number> {
    const { rows } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM audit_log WHERE entity_id = $1 AND action_code = $2`,
      [farmerId, actionCode],
    );
    return Number(rows[0]!.n);
  }

  async function emailVerified(): Promise<unknown> {
    return ((await service.getMyProfile(actor)) as Record<string, unknown>)['emailVerified'];
  }

  it('BR-302a: a failure in the second statement (farmers) leaves users.email, the name and the verified mark unchanged', async (ctx) => {
    if (!ready) return ctx.skip();
    const auditsBefore = await auditCount('farmer.profile.edit_own');
    // '2000-02-30' is refused by the route schema (BR-302e); called on the service directly here so
    // the bad date reaches Postgres AFTER users was updated, which is exactly the old split-write bug.
    await expect(
      service.updateMyProfile(actor, { fullName: 'Half Applied', email: null, dob: '2000-02-30' }),
    ).rejects.toMatchObject({ code: '22008' });

    expect(await state()).toEqual({ email: OLD, full_name: 'BR-302 Farmer', verified_email: OLD });
    expect(await emailVerified()).toBe(true);
    expect(await auditCount('farmer.profile.edit_own')).toBe(auditsBefore);
  });

  it('BR-302b/g: PATCH email:null removes the email, clears the mark, and writes one edit_own audit row', async (ctx) => {
    if (!ready) return ctx.skip();
    const auditsBefore = await auditCount('farmer.profile.edit_own');
    const res = (await service.updateMyProfile(actor, { email: null })) as Record<string, unknown>;
    expect(res['email']).toBeNull();
    expect(res['emailVerified']).toBe(false);
    expect(await state()).toMatchObject({ email: null, verified_email: null });
    expect(await auditCount('farmer.profile.edit_own')).toBe(auditsBefore + 1);
  });

  it('BR-302e: PATCH /farmers/me with an impossible or future dob is 422 and writes nothing', async (ctx) => {
    if (!ready) return ctx.skip();
    const today = istDateOf(new Date());
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    for (const dob of ['2000-02-30', tomorrow]) {
      const res = await request(app)
        .patch('/v1/farmers/me')
        .set('Authorization', `Bearer ${farmerToken}`)
        .send({ fullName: 'Should Not Apply', dob });
      expect(res.status, dob).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
      expect(JSON.stringify(res.body.errors ?? {})).toContain('dob');
    }
    expect((await state()).full_name).toBe('BR-302 Farmer');
  });

  it('BR-302b: PATCH /farmers/me with a different email is 422 on body.email and users.email is unchanged', async (ctx) => {
    if (!ready) return ctx.skip();
    const res = await request(app)
      .patch('/v1/farmers/me')
      .set('Authorization', `Bearer ${farmerToken}`)
      .send({ email: TAKEN });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.errors).toHaveProperty(['body.email']);
    expect((await state()).email).toBe(OLD);
  });

  it('BR-302f: the stored hash equals sha256(code); the pending address lives only on the code row', async (ctx) => {
    if (!ready) return ctx.skip();
    await service.requestMyEmailOtp(actor, { email: NEW });
    const { rows } = await pool.query<{ code_hash: string; email: string }>(
      `SELECT code_hash, email FROM farmer_email_verifications WHERE farmer_id = $1`,
      [farmerId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.code_hash).toBe(sha256(sent[0]!.code));
    expect(rows[0]!.email).toBe(NEW);
    expect((await state()).email).toBe(OLD);
  });

  it('BR-302f: a code checked against another address is refused and NOT counted as a wrong attempt', async (ctx) => {
    if (!ready) return ctx.skip();
    await service.requestMyEmailOtp(actor, { email: NEW });
    await expect(service.verifyMyEmail(actor, { email: `x-${NEW}`, code: sent[0]!.code })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    const { rows } = await pool.query<{ attempts: number }>(
      `SELECT attempts FROM farmer_email_verifications WHERE farmer_id = $1`,
      [farmerId],
    );
    expect(rows[0]!.attempts).toBe(0);
    expect((await state()).email).toBe(OLD);
  });

  it('BR-302b/f/g: verify writes users.email and the verified address together, once; the code (and any older one) is spent', async (ctx) => {
    if (!ready) return ctx.skip();
    const auditsBefore = await auditCount('farmer.profile.email_verified');
    const OTHER_NEW = `other-${NEW}`;
    await service.requestMyEmailOtp(actor, { email: OTHER_NEW }); // older code, for another address
    clock.offsetMs += 61_000;
    await service.requestMyEmailOtp(actor, { email: NEW });
    const older = sent[0]!.code;
    const newer = sent[1]!.code;

    const res = (await service.verifyMyEmail(actor, { email: NEW, code: newer })) as Record<string, unknown>;
    expect(res['email']).toBe(NEW);
    expect(res['emailVerified']).toBe(true);
    expect(await state()).toMatchObject({ email: NEW, verified_email: NEW });
    expect(await auditCount('farmer.profile.email_verified')).toBe(auditsBefore + 1);

    await expect(service.verifyMyEmail(actor, { email: NEW, code: newer })).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(service.verifyMyEmail(actor, { email: OTHER_NEW, code: older })).rejects.toMatchObject({
      code: 'OTP_INVALID',
    });
    expect((await state()).email).toBe(NEW);
  });

  it('BR-302b: an address held by another account is 409 at code request and at verify (re-checked in the transaction)', async (ctx) => {
    if (!ready) return ctx.skip();
    await expect(service.requestMyEmailOtp(actor, { email: TAKEN })).rejects.toMatchObject({ code: 'CONFLICT', status: 409 });

    // Free at request time, taken by someone else before verify.
    const LATE = `late-${NEW}`;
    await service.requestMyEmailOtp(actor, { email: LATE });
    await pool.query(`UPDATE users SET email = $2 WHERE id = $1`, [otherUserId, LATE]);
    try {
      await expect(service.verifyMyEmail(actor, { email: LATE, code: sent[0]!.code })).rejects.toMatchObject({
        code: 'CONFLICT',
        status: 409,
      });
      expect(await state()).toMatchObject({ email: OLD, verified_email: OLD });
    } finally {
      await pool.query(`UPDATE users SET email = $2 WHERE id = $1`, [otherUserId, TAKEN]);
    }
  });

  it('BR-302c: changing users.email directly (any path) makes emailVerified false', async (ctx) => {
    if (!ready) return ctx.skip();
    expect(await emailVerified()).toBe(true);
    await pool.query(`UPDATE users SET email = $2 WHERE id = $1`, [userId, `direct-${NEW}`]);
    expect(await emailVerified()).toBe(false);
    // Same address in another case is still the verified one.
    await pool.query(`UPDATE users SET email = $2 WHERE id = $1`, [userId, OLD.toUpperCase()]);
    expect(await emailVerified()).toBe(true);
  });

  it('BR-302c: an admin edit of the email (PATCH /admin/farmers/{id}) leaves no stale verified mark', async (ctx) => {
    if (!ready) return ctx.skip();
    const { adminFarmersService } = await import('../admin-farmers/admin-farmers.service.js');
    expect(await emailVerified()).toBe(true);
    await adminFarmersService.update(aScope({ permission: 'farmer.profile.edit', userId: IDS.userSuperAdmin }), null, farmerId, {
      email: `admin-${NEW}`,
    });
    expect((await state()).email).toBe(`admin-${NEW}`);
    expect(await emailVerified()).toBe(false);
  });

  it('BR-302f: concurrent code requests for one farmer send ONE code (cooldown serialised by the advisory lock)', async (ctx) => {
    if (!ready) return ctx.skip();
    // Widens the read-then-insert window: each request pauses after reading the recent sends.
    // Without the per-farmer lock all four read "nothing sent" and all four insert and send.
    const slowRead = createFarmerApplicationsService(
      {
        ...farmerApplicationsRepo,
        recentFarmerEmailChallengeTimes: async (db, id, since) => {
          const times = await farmerApplicationsRepo.recentFarmerEmailChallengeTimes(db, id, since);
          await new Promise((resolve) => setTimeout(resolve, 75));
          return times;
        },
      },
      undefined,
      {
        uploads: { findById: async () => null },
        photoStorage: new InMemoryBlobStorage(),
        emailConfigured: () => true,
        sendEmailOtp: async (email, code) => {
          sent.push({ email, code });
        },
        exposeDevEmailOtp: false,
        now: () => new Date(Date.now() + clock.offsetMs),
      },
    );
    const results = await Promise.allSettled([
      slowRead.requestMyEmailOtp(actor, { email: NEW }),
      slowRead.requestMyEmailOtp(actor, { email: NEW }),
      slowRead.requestMyEmailOtp(actor, { email: NEW }),
      slowRead.requestMyEmailOtp(actor, { email: NEW }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const refused = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(ok).toHaveLength(1);
    for (const r of refused) expect(r.reason).toMatchObject({ code: 'OTP_RESEND_TOO_SOON' });
    const { rows } = await pool.query(`SELECT 1 FROM farmer_email_verifications WHERE farmer_id = $1`, [farmerId]);
    expect(rows).toHaveLength(1);
    expect(sent).toHaveLength(1);
  });
});
