/**
 * BR-262: an account holding FARMER and CUSTOMER (BR-135) switches the active
 * role of its session without re-entering credentials, and a session issued
 * for one role stays that role across refresh.
 *
 * The HTTP-only checks (no token, a staff token, a bad body) need no database.
 * Everything that issues or rotates tokens runs against a real Postgres: the
 * guarantees under test (old refresh token dead, session revoked, the role
 * held) are SQL, so a mocked repo could not catch a wrong predicate.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { RoleCode } from '@tohfa/shared-types';
import { createApp } from '../../app.js';
import { signAccessToken } from '../../auth/jwt.js';
import { pool } from '../../db/pool.js';
import { describeIfDatabase, newId } from '../../test/factories.js';
import { randomMobile, requireDatabaseTables, requireTestDatabaseName } from '../../test/dbFixtures.js';
import { authRepo } from './auth.repo.js';
import { createAuthService } from './auth.service.js';
import { customerOtpRepo } from './customerOtp.repo.js';

const app = createApp();
const PASSWORD = 'Switch-Role-9';

interface AccessClaims {
  roles: Array<{ code: string }>;
  farmerId: string | null;
  customerId: string | null;
  sessionId?: string;
}

const claims = (accessToken: string): AccessClaims => jwt.decode(accessToken) as AccessClaims;
const sessionOf = (refreshToken: string): string => (jwt.decode(refreshToken) as { jti: string }).jti;

describe('BR-262: POST /v1/auth/switch-role is authenticated and limited to FARMER / CUSTOMER', () => {
  it('BR-262: rejects a request with no token with 401', async () => {
    const res = await request(app).post('/v1/auth/switch-role').send({ roleCode: 'FARMER' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('BR-262: a staff admin session has no permission to switch (403 FORBIDDEN)', async () => {
    const token = signAccessToken({
      sub: newId(),
      roles: [{ code: RoleCode.SUPER_ADMIN }],
      farmerId: null,
      customerId: null,
    });
    const res = await request(app)
      .post('/v1/auth/switch-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ roleCode: 'CUSTOMER' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('BR-262: a roleCode other than FARMER or CUSTOMER is a validation error, never a session', async () => {
    const token = signAccessToken({
      sub: newId(),
      roles: [{ code: RoleCode.CUSTOMER }],
      farmerId: null,
      customerId: null,
    });
    const res = await request(app)
      .post('/v1/auth/switch-role')
      .set('Authorization', `Bearer ${token}`)
      .send({ roleCode: 'SUPER_ADMIN' });
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
    expect(res.body.accessToken).toBeUndefined();
  });
});

describeIfDatabase('BR-262: switching the active role of a FARMER + CUSTOMER account (real database)', () => {
  let ready = false;
  const createdUserIds: string[] = [];

  async function roleId(code: string): Promise<string> {
    const { rows } = await pool.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [code]);
    if (rows[0] === undefined) throw new Error(`role ${code} is not seeded`);
    return rows[0].id;
  }

  /** A user with a password, the given role rows, and optionally a live farmers row and a customers row. */
  async function createAccount(opts: {
    roles: Array<'FARMER' | 'CUSTOMER'>;
    farmersRow: boolean;
  }): Promise<{ userId: string; mobile: string; farmerId: string | null; customerId: string | null }> {
    const mobile = randomMobile();
    const userId = newId();
    await pool.query(
      `INSERT INTO users (id, mobile, full_name, user_type, status, password_hash)
       VALUES ($1, $2, 'BR-262 Fixture', $3, 'ACTIVE', $4)`,
      [userId, mobile, opts.roles.includes('CUSTOMER') ? 'CUSTOMER' : 'FARMER', await bcrypt.hash(PASSWORD, 4)],
    );
    createdUserIds.push(userId);
    for (const code of opts.roles) {
      await pool.query(`INSERT INTO user_roles (user_id, role_id, role_code) VALUES ($1, $2, $3)`, [
        userId,
        await roleId(code),
        code,
      ]);
    }
    let farmerId: string | null = null;
    if (opts.farmersRow) {
      farmerId = newId();
      await pool.query(`INSERT INTO farmers (id, user_id, tohfa_farmer_id) VALUES ($1, $2, $3)`, [
        farmerId,
        userId,
        `TOHFA-251-${farmerId.slice(0, 8)}`,
      ]);
    }
    const customerId = opts.roles.includes('CUSTOMER')
      ? await customerOtpRepo.ensureCustomerAndWallet(pool, userId)
      : null;
    return { userId, mobile, farmerId, customerId };
  }

  async function login(mobile: string, roleCode?: 'FARMER' | 'CUSTOMER') {
    const res = await request(app)
      .post('/v1/auth/login')
      .send({ mobile, password: PASSWORD, ...(roleCode === undefined ? {} : { roleCode }) });
    expect(res.status).toBe(200);
    return res.body as { accessToken: string; refreshToken: string };
  }

  const switchRole = (accessToken: string, roleCode: string) =>
    request(app).post('/v1/auth/switch-role').set('Authorization', `Bearer ${accessToken}`).send({ roleCode });

  const refresh = (refreshToken: string) => request(app).post('/v1/auth/refresh').send({ refreshToken });

  beforeAll(async () => {
    ready = await requireDatabaseTables('users', 'user_roles', 'farmers', 'customers', 'sessions', 'refresh_tokens');
    if (ready) await requireTestDatabaseName(pool);
  });

  afterAll(async () => {
    // Rows stay behind on purpose: audit_log is append-only and references the
    // fixture users, and every mobile is random, so nothing collides next run.
    createdUserIds.length = 0;
  });

  it('BR-262a: a CUSTOMER session switches to FARMER: the new access token carries FARMER only, with the farmerId and no customerId', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');
    expect(claims(session.accessToken).roles.map((r) => r.code)).toEqual(['CUSTOMER']);

    const res = await switchRole(session.accessToken, 'FARMER');
    expect(res.status).toBe(200);
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(res.body.user.roles.map((r: { code: string }) => r.code)).toEqual(['FARMER']);
    const c = claims(res.body.accessToken as string);
    expect(c.roles.map((r) => r.code)).toEqual(['FARMER']);
    expect(c.farmerId).toBe(account.farmerId);
    expect(c.customerId).toBeNull();
  });

  it('BR-262a: a FARMER session switches back to CUSTOMER: CUSTOMER only, the customerId and no farmerId (BR-16)', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'FARMER');

    const res = await switchRole(session.accessToken, 'CUSTOMER');
    expect(res.status).toBe(200);
    const c = claims(res.body.accessToken as string);
    expect(c.roles.map((r) => r.code)).toEqual(['CUSTOMER']);
    expect(c.customerId).toBe(account.customerId);
    expect(c.farmerId).toBeNull();
  });

  it('BR-262b: the switched-from refresh token can no longer be used and its session is revoked', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');

    const res = await switchRole(session.accessToken, 'FARMER');
    expect(res.status).toBe(200);
    expect(sessionOf(res.body.refreshToken as string)).not.toBe(sessionOf(session.refreshToken));

    const replay = await refresh(session.refreshToken);
    expect(replay.status).toBe(401);
    const { rows } = await pool.query<{ revoked_at: Date | null; revoke_reason: string | null }>(
      `SELECT revoked_at, revoke_reason FROM sessions WHERE id = $1`,
      [sessionOf(session.refreshToken)],
    );
    expect(rows[0]!.revoked_at).not.toBeNull();
    expect(rows[0]!.revoke_reason).toBe('ROLE_SWITCHED');

    // The new pair is live.
    const fresh = await refresh(res.body.refreshToken as string);
    expect(fresh.status).toBe(200);
  });

  it('BR-262c: switching to a role the account does not hold is 403 ROLE_NOT_HELD and the session is untouched', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER'], farmersRow: false });
    const session = await login(account.mobile);

    const res = await switchRole(session.accessToken, 'FARMER');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ROLE_NOT_HELD');
    expect(res.body.accessToken).toBeUndefined();

    const stillLive = await refresh(session.refreshToken);
    expect(stillLive.status).toBe(200);
  });

  it('BR-262c: a FARMER role row without a live farmers row does not count as holding FARMER', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: false });
    const session = await login(account.mobile, 'CUSTOMER');

    const res = await switchRole(session.accessToken, 'FARMER');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ROLE_NOT_HELD');
  });

  it('BR-262d: a refresh keeps the switched role instead of widening back to every role held', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'FARMER');
    const switched = await switchRole(session.accessToken, 'CUSTOMER');
    expect(switched.status).toBe(200);

    const res = await refresh(switched.body.refreshToken as string);
    expect(res.status).toBe(200);
    const c = claims(res.body.accessToken as string);
    expect(c.roles.map((r) => r.code)).toEqual(['CUSTOMER']);
    expect(c.farmerId).toBeNull();

    // And the rotated token carries the role on to the next refresh.
    const again = await refresh(res.body.refreshToken as string);
    expect(again.status).toBe(200);
    expect(claims(again.body.accessToken as string).roles.map((r) => r.code)).toEqual(['CUSTOMER']);
  });

  it('BR-262d: a login completed with roleCode stays that role across refresh (the entry the person chose)', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');

    const res = await refresh(session.refreshToken);
    expect(res.status).toBe(200);
    const c = claims(res.body.accessToken as string);
    expect(c.roles.map((r) => r.code)).toEqual(['CUSTOMER']);
    expect(c.farmerId).toBeNull();
  });

  it('BR-262d: a customer OTP sign-in (BR-153) of a dual-role account stays CUSTOMER across refresh', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const sent = await request(app).post('/v1/auth/customer/otp/send').send({ mobile: account.mobile });
    expect(sent.status).toBe(202);
    const verified = await request(app)
      .post('/v1/auth/customer/otp/verify')
      .send({ mobile: account.mobile, challengeId: sent.body.challengeId, otp: sent.body._mockCode });
    expect(verified.status).toBe(200);

    const res = await refresh(verified.body.refreshToken as string);
    expect(res.status).toBe(200);
    const c = claims(res.body.accessToken as string);
    expect(c.roles.map((r) => r.code)).toEqual(['CUSTOMER']);
    expect(c.farmerId).toBeNull();
  });

  it('BR-262e: a switch writes one auth.session.switch_role audit row naming both roles', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');
    const res = await switchRole(session.accessToken, 'FARMER');
    expect(res.status).toBe(200);

    const { rows } = await pool.query<{ actor_id: string; after: { roleCode?: string; fromRoles?: string[] } }>(
      `SELECT actor_id, after FROM audit_log WHERE action_code = 'auth.session.switch_role' AND actor_id = $1`,
      [account.userId],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.after.roleCode).toBe('FARMER');
    expect(rows[0]!.after.fromRoles).toEqual(['CUSTOMER']);
  });

  it('BR-262g: two concurrent switches with one access token allow only one and create only one new session', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');
    const oldSessionId = sessionOf(session.refreshToken);

    const [r1, r2] = await Promise.all([
      switchRole(session.accessToken, 'FARMER'),
      switchRole(session.accessToken, 'FARMER'),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);

    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [account.userId, oldSessionId],
    );
    expect(rows).toHaveLength(1);
  });

  it('BR-262g: even when two concurrent switchRole calls pass the pre-tx read simultaneously, only one commits inside the transaction', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');
    const oldSessionId = sessionOf(session.refreshToken);

    // Hold both concurrent calls after findSessionById + getUserRoles so both enter
    // withTransaction simultaneously and contend on the conditional revoke in SQL.
    let arrived = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const syncedRepo = {
      ...authRepo,
      getUserRoles: async (db: Parameters<typeof authRepo.getUserRoles>[0], userId: string) => {
        const res = await authRepo.getUserRoles(db, userId);
        arrived += 1;
        if (arrived === 2) release();
        await gate;
        return res;
      },
    };
    const syncedService = createAuthService(syncedRepo);
    const actor = {
      userId: account.userId,
      roles: [{ code: RoleCode.CUSTOMER }],
      farmerId: null,
      customerId: account.customerId,
      sessionId: oldSessionId,
    };

    const results = await Promise.allSettled([
      syncedService.switchRole(actor, { roleCode: 'FARMER' }),
      syncedService.switchRole(actor, { roleCode: 'FARMER' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });

    const { rows } = await pool.query<{ id: string }>(
      `SELECT id FROM sessions WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL`,
      [account.userId, oldSessionId],
    );
    expect(rows).toHaveLength(1);
  });

  it('BR-262g: an already-switched-from access token cannot switch again (401)', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');

    const first = await switchRole(session.accessToken, 'FARMER');
    expect(first.status).toBe(200);

    const replay = await switchRole(session.accessToken, 'FARMER');
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('UNAUTHENTICATED');
  });

  it('BR-262g: removing a role from the account makes refresh return 401', async (ctx) => {
    if (!ready) return ctx.skip();
    const account = await createAccount({ roles: ['CUSTOMER', 'FARMER'], farmersRow: true });
    const session = await login(account.mobile, 'CUSTOMER');
    const switched = await switchRole(session.accessToken, 'FARMER');
    expect(switched.status).toBe(200);

    await pool.query(`DELETE FROM user_roles WHERE user_id = $1 AND role_code = 'FARMER'`, [account.userId]);

    const refreshed = await refresh(switched.body.refreshToken as string);
    expect(refreshed.status).toBe(401);
    expect(refreshed.body.code).toBe('UNAUTHENTICATED');
  });
});
