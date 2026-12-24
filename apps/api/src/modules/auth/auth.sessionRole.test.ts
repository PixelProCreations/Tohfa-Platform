/**
 * BR-262: a session keeps the role it was issued for.
 *
 * Observed defect: the seeded super admin also holds a FARMER role. A web login
 * completed with roleCode SUPER_ADMIN got an access token for SUPER_ADMIN only,
 * but the first POST /auth/refresh re-issued every role the account holds
 * (SUPER_ADMIN + FARMER, plus a farmerId), and that second role changed scope
 * resolution so the admin customer list came back empty and customer detail 404.
 *
 * Unit tests against a mocked repo. The farmerId / customerId lookups are raw
 * `pool.query` calls in the service, so the pool is replaced by a fake that
 * answers them; no database is needed.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { PoolClient } from 'pg';
import type * as PoolModule from '../../db/pool.js';
import { createAuthService } from './auth.service.js';
import type { AuthRepo, RefreshTokenRow, SessionRow, UserRow } from './auth.repo.js';

const FARMER_ID = '70000000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '70000000-0000-4000-8000-000000000002';

vi.mock('../../db/pool.js', async (importOriginal) => {
  const actual = await importOriginal<typeof PoolModule>();
  const query = async (sql: string) => {
    if (/FROM farmers/i.test(sql)) return { rows: [{ id: '70000000-0000-4000-8000-000000000001' }], rowCount: 1 };
    if (/FROM customers/i.test(sql)) return { rows: [{ id: '70000000-0000-4000-8000-000000000002' }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
  return {
    ...actual,
    pool: { query },
    withTransaction: async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> =>
      fn({ query } as unknown as PoolClient),
  };
});

const USER_ID = '00000000-0000-4000-8000-000000000201';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const MOBILE = '+919876500201';
const PASSWORD = 'Session-Role-9';

type RoleRow = Awaited<ReturnType<AuthRepo['getUserRoles']>>[number];
const role = (code: string): RoleRow => ({
  role_code: code as RoleRow['role_code'],
  warehouse_id: null,
  warehouse_name: null,
  zone_id: null,
  zone_name: null,
});

interface AccessClaims {
  roles: Array<{ code: string }>;
  farmerId: string | null;
  customerId: string | null;
}
const claims = (token: string): AccessClaims => jwt.decode(token) as AccessClaims;
const codes = (token: string): string[] => claims(token).roles.map((r) => r.code);
const hashValue = (v: string): string => crypto.createHash('sha256').update(v).digest('hex');

let passwordHash: string;
beforeAll(async () => {
  // Low cost: these tests are about the session's roles, not about bcrypt.
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

/**
 * A repo that remembers every refresh token it issued, so a token returned by
 * login can be presented to refreshToken(). `roles` is read on every call, so a
 * test can change what the account holds between login and refresh.
 */
function harness(userType: string, initialRoles: RoleRow[]) {
  const state = { roles: initialRoles };
  const tokens = new Map<string, RefreshTokenRow>();
  const user: UserRow = {
    id: USER_ID,
    mobile: MOBILE,
    email: null,
    password_hash: passwordHash,
    full_name: 'Session Role User',
    preferred_locale: 'en',
    user_type: userType,
    status: 'ACTIVE',
    mfa_enabled: false,
    last_login_at: null,
    created_at: new Date(),
  } as UserRow;
  const session = {
    id: SESSION_ID,
    user_id: USER_ID,
    device_id: null,
    platform: null,
    fcm_token: null,
    user_agent: null,
    last_seen_ip: null,
    issued_at: new Date(),
    expires_at: new Date(Date.now() + 86_400_000),
    last_seen_at: null,
    revoked_at: null,
    revoked_by: null,
    revoke_reason: null,
  } as SessionRow;
  const store = (params: { sessionId: string; userId: string; tokenHash: string; expiresAt: Date }) => {
    const row: RefreshTokenRow = {
      id: crypto.randomUUID(),
      session_id: params.sessionId,
      user_id: params.userId,
      token_hash: params.tokenHash,
      issued_at: new Date(),
      expires_at: params.expiresAt,
      used_at: null,
      revoked_at: null,
      replaced_by: null,
    };
    tokens.set(params.tokenHash, row);
    return row;
  };
  const repo = {
    findUserByMobile: async () => user,
    findUserById: async () => user,
    getUserRoles: async () => state.roles,
    updateUserLastLogin: async () => {},
    createSession: async () => session,
    findSessionById: async () => session,
    createRefreshToken: async (_db: unknown, params: Parameters<typeof store>[0]) => store(params),
    findRefreshTokenByHash: async (_db: unknown, hash: string) => tokens.get(hash) ?? null,
    rotateRefreshToken: async (_db: unknown, oldId: string, params: Parameters<typeof store>[0]) => {
      for (const row of tokens.values()) if (row.id === oldId) row.used_at = new Date();
      return store(params);
    },
    revokeSessionTokenFamily: async () => {},
  } as unknown as AuthRepo;
  return { state, service: createAuthService(repo), tokens };
}

interface Pair {
  accessToken: string;
  refreshToken: string;
}

describe('BR-262: a session keeps the role it was issued for across refresh', () => {
  it('BR-262: a SUPER_ADMIN + FARMER account signed in as SUPER_ADMIN refreshes to exactly [SUPER_ADMIN] with no farmerId', async () => {
    const { service } = harness('ADMIN', [role('SUPER_ADMIN'), role('FARMER')]);
    const login = (await service.login({ mobile: MOBILE, password: PASSWORD, roleCode: 'SUPER_ADMIN' })) as Pair;
    expect(codes(login.accessToken)).toEqual(['SUPER_ADMIN']);

    const refreshed = (await service.refreshToken(login.refreshToken)) as Pair;
    expect(codes(refreshed.accessToken)).toEqual(['SUPER_ADMIN']);
    expect(claims(refreshed.accessToken).farmerId).toBeNull();

    // And the rotated refresh token stays bound too.
    const again = (await service.refreshToken(refreshed.refreshToken)) as Pair;
    expect(codes(again.accessToken)).toEqual(['SUPER_ADMIN']);
  });

  it('BR-262: a refresh never adds a role the session was not issued, even one granted after sign-in', async () => {
    const h = harness('ADMIN', [role('TOHFA_ADMIN')]);
    const login = (await h.service.login({ mobile: MOBILE, password: PASSWORD })) as Pair;
    expect(codes(login.accessToken)).toEqual(['TOHFA_ADMIN']);

    h.state.roles = [role('TOHFA_ADMIN'), role('FARMER')];
    const refreshed = (await h.service.refreshToken(login.refreshToken)) as Pair;
    expect(codes(refreshed.accessToken)).toEqual(['TOHFA_ADMIN']);
    expect(claims(refreshed.accessToken).farmerId).toBeNull();
  });

  it('BR-262: a role revoked since sign-in is not re-issued; the session ends with 401', async () => {
    const h = harness('ADMIN', [role('SUPER_ADMIN'), role('FARMER')]);
    const login = (await h.service.login({ mobile: MOBILE, password: PASSWORD, roleCode: 'SUPER_ADMIN' })) as Pair;

    h.state.roles = [role('FARMER')];
    await expect(h.service.refreshToken(login.refreshToken)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('BR-262: a session issued for FARMER keeps FARMER with its farmerId and no customerId', async () => {
    const { service } = harness('FARMER', [role('FARMER'), role('CUSTOMER')]);
    const login = (await service.login({ mobile: MOBILE, password: PASSWORD, roleCode: 'FARMER' })) as Pair;

    const refreshed = (await service.refreshToken(login.refreshToken)) as Pair;
    expect(codes(refreshed.accessToken)).toEqual(['FARMER']);
    expect(claims(refreshed.accessToken).farmerId).toBe(FARMER_ID);
    expect(claims(refreshed.accessToken).customerId).toBeNull();
  });

  it('BR-262: a session issued for CUSTOMER never carries a farmerId after refresh (BR-16)', async () => {
    const { service } = harness('FARMER', [role('FARMER'), role('CUSTOMER')]);
    const login = (await service.login({ mobile: MOBILE, password: PASSWORD, roleCode: 'CUSTOMER' })) as Pair;
    expect(claims(login.accessToken).farmerId).toBeNull();

    const refreshed = (await service.refreshToken(login.refreshToken)) as Pair;
    expect(codes(refreshed.accessToken)).toEqual(['CUSTOMER']);
    expect(claims(refreshed.accessToken).farmerId).toBeNull();
    expect(claims(refreshed.accessToken).customerId).toBe(CUSTOMER_ID);
  });

  it('BR-262: an account with no role rows refreshes exactly as before (user_type fall-back)', async () => {
    const { service } = harness('CUSTOMER', []);
    const login = (await service.login({ mobile: MOBILE, password: PASSWORD })) as Pair;
    expect(codes(login.accessToken)).toEqual(['CUSTOMER']);

    const refreshed = (await service.refreshToken(login.refreshToken)) as Pair;
    expect(codes(refreshed.accessToken)).toEqual(['CUSTOMER']);
    expect(claims(refreshed.accessToken).customerId).toBe(CUSTOMER_ID);
  });

  it('BR-262: the bound role travels in the signed refresh token, never in a client-supplied field', async () => {
    const h = harness('ADMIN', [role('SUPER_ADMIN'), role('FARMER')]);
    const login = (await h.service.login({ mobile: MOBILE, password: PASSWORD, roleCode: 'SUPER_ADMIN' })) as Pair;
    expect((jwt.decode(login.refreshToken) as { roleCode?: string }).roleCode).toBe('SUPER_ADMIN');
    // A tampered claim fails signature verification.
    const [head, , sig] = login.refreshToken.split('.');
    const body = Buffer.from(
      JSON.stringify({ ...(jwt.decode(login.refreshToken) as object), roleCode: 'FARMER' }),
    ).toString('base64url');
    const forged = `${head}.${body}.${sig}`;
    h.tokens.set(hashValue(forged), { ...[...h.tokens.values()][0]!, token_hash: hashValue(forged) });
    await expect(h.service.refreshToken(forged)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
