/**
 * BR-262: hardening of Switch account on mobile (`roles/farmer/api/auth.ts`
 * `switchAccountWithProfile` + `roles/farmer/App.tsx` `switchAccountTo`).
 * Pins that new tokens are not saved until follow-up `GET /auth/me` succeeds,
 * and a failing `/auth/me` restores the old tokens, preserves entry role and
 * caches, and surfaces the error so the caller shows its "could not switch"
 * copy.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const clientState = vi.hoisted(() => ({ token: 'old-access' as string | null }));
const storageState = vi.hoisted(() => ({
  tokens: { accessToken: 'old-access', refreshToken: 'old-refresh' } as { accessToken: string; refreshToken: string } | null,
}));

vi.mock('../../../shell/api/client', () => ({
  getAccessToken: vi.fn(() => clientState.token),
  setAccessToken: vi.fn((t: string | null) => {
    clientState.token = t;
  }),
  request: vi.fn(),
}));

vi.mock('../../../shell/auth/api', () => ({
  fetchCurrentUser: vi.fn(),
  forgotPassword: vi.fn(),
  login: vi.fn(),
  loginWithOAuth: vi.fn(),
  logout: vi.fn(),
  resetPassword: vi.fn(),
  sendOtp: vi.fn(),
  switchRole: vi.fn(),
  verifyOtp: vi.fn(),
}));

const entryState = vi.hoisted(() => ({ side: 'FARMER' as string }));
vi.mock('../../../shell/auth/entryRole', () => ({
  rememberEntryRole: vi.fn(async (side: string) => {
    entryState.side = side;
  }),
  forgetEntryRole: vi.fn(async () => undefined),
}));

const cacheCleared = vi.hoisted(() => ({ query: 0, certs: 0 }));
vi.mock('../../../shell/api/queryClient', () => ({
  queryClient: {
    clear: vi.fn(() => {
      cacheCleared.query += 1;
    }),
  },
}));
vi.mock('../api/farmer', () => ({
  clearCertificationsCache: vi.fn(() => {
    cacheCleared.certs += 1;
  }),
}));

vi.mock('../storage/tokenStorage', () => ({
  saveTokens: vi.fn(async (accessToken: string, refreshToken: string) => {
    storageState.tokens = { accessToken, refreshToken };
  }),
  clearTokens: vi.fn(async () => {
    storageState.tokens = null;
  }),
  getAccessToken: vi.fn(async () => storageState.tokens?.accessToken ?? null),
  tokenStorage: {
    getTokens: vi.fn(async () => storageState.tokens),
    setTokens: vi.fn(async (t: { accessToken: string; refreshToken: string }) => {
      storageState.tokens = t;
    }),
    clearTokens: vi.fn(async () => {
      storageState.tokens = null;
    }),
  },
}));

import * as shellAuthApi from '../../../shell/auth/api';
import * as tokenStore from '../storage/tokenStorage';
import { switchAccountWithProfile } from '../api/auth';

const apiSwitchRole = vi.mocked(shellAuthApi.switchRole);
const apiFetchCurrentUser = vi.mocked(shellAuthApi.fetchCurrentUser);

const SWITCH_RESPONSE = {
  accessToken: 'new-access',
  refreshToken: 'new-refresh',
  tokenType: 'Bearer' as const,
  expiresIn: 900,
  requiresRoleSelection: false as const,
  user: {
    id: 'user-1',
    fullName: 'Dual Role',
    userType: 'FARMER',
    roles: [{ code: 'CUSTOMER' }],
    preferredLocale: 'en' as const,
  },
};

const ME_RESPONSE = {
  id: 'user-1',
  fullName: 'Dual Role',
  mobile: '+919876543210',
  email: null,
  userType: 'CUSTOMER',
  preferredLocale: 'en' as const,
  roles: [{ code: 'CUSTOMER' }],
  permissions: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  clientState.token = 'old-access';
  storageState.tokens = { accessToken: 'old-access', refreshToken: 'old-refresh' };
  entryState.side = 'FARMER';
  cacheCleared.query = 0;
  cacheCleared.certs = 0;
});

describe('BR-262: mobile switchAccountWithProfile + App.tsx switchAccountTo hardening', () => {
  it('BR-262f: when follow-up /auth/me fails, new tokens are not saved, old tokens are restored, caches/entry stay intact and the error rejects', async () => {
    apiSwitchRole.mockResolvedValueOnce(SWITCH_RESPONSE);
    const meBoom = new Error('network error');
    apiFetchCurrentUser.mockRejectedValueOnce(meBoom);

    await expect(switchAccountWithProfile('CUSTOMER')).rejects.toBe(meBoom);

    expect(apiFetchCurrentUser).toHaveBeenCalledTimes(1);
    expect(clientState.token).toBe('old-access');
    expect(storageState.tokens).toEqual({ accessToken: 'old-access', refreshToken: 'old-refresh' });
    expect(entryState.side).toBe('FARMER');
    expect(cacheCleared).toEqual({ query: 0, certs: 0 });
  });

  it('BR-262f: saves new tokens, updates entryRole and clears caches only after /auth/me succeeds', async () => {
    apiSwitchRole.mockResolvedValueOnce(SWITCH_RESPONSE);
    apiFetchCurrentUser.mockImplementationOnce(async () => {
      // During /auth/me, the persistent store still holds the old tokens (new tokens not stored yet),
      // while the in-memory token authenticates the /auth/me call.
      expect(clientState.token).toBe('new-access');
      expect(storageState.tokens).toEqual({ accessToken: 'old-access', refreshToken: 'old-refresh' });
      return ME_RESPONSE as never;
    });

    const res = await switchAccountWithProfile('CUSTOMER');
    expect(res.me).toEqual(ME_RESPONSE);
    expect(tokenStore.saveTokens).toHaveBeenCalledWith('new-access', 'new-refresh');
    expect(storageState.tokens).toEqual({ accessToken: 'new-access', refreshToken: 'new-refresh' });
    expect(entryState.side).toBe('CUSTOMER');
    expect(cacheCleared).toEqual({ query: 1, certs: 1 });
  });

  it('BR-262f: App.tsx switchAccountTo waits for switchAccountWithProfile (incl. /auth/me) before clearing admin role, bumping epoch or navigating', () => {
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8');
    const body = appSrc.match(/const switchAccountTo = useCallback\([\s\S]*?\[\s*navigate\s*\],?\s*\);/)?.[0] ?? '';
    expect(body).toContain('await switchAccountWithProfile(target)');
    const switchIdx = body.indexOf('switchAccountWithProfile');
    const epochIdx = body.indexOf('setSessionEpoch');
    const navIdx = body.indexOf('navigate(');
    expect(switchIdx).toBeGreaterThan(-1);
    expect(epochIdx).toBeGreaterThan(switchIdx);
    expect(navIdx).toBeGreaterThan(switchIdx);
  });

  it('CustomerAccountSettingsScreen switchError uses design tokens instead of raw fontSize', () => {
    const settingsSrc = fs.readFileSync(
      path.resolve(__dirname, '../../customer/screens/CustomerAccountSettingsScreen.tsx'),
      'utf8',
    );
    const block = settingsSrc.match(/switchError:\s*\{[\s\S]*?\}/)?.[0] ?? '';
    expect(block).toContain('customerType.');
    expect(block).toContain('customerSpacing.');
    expect(block).not.toMatch(/fontSize:\s*12\.5/);
  });
});
