import { describe, expect, it, vi } from 'vitest';
import {
  canSwitchAccount,
  performAccountSwitch,
  switchTargetFor,
  type SwitchAccountSteps,
} from './switchAccount';

function steps(overrides: Partial<SwitchAccountSteps> = {}): SwitchAccountSteps & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    callSwitch: vi.fn(async (roleCode) => {
      calls.push(`switch:${roleCode}`);
      return {
        accessToken: 'access-new',
        refreshToken: 'refresh-new',
        user: { roles: [{ code: roleCode }] },
      };
    }),
    storeTokens: vi.fn(async (access, refresh) => {
      calls.push(`store:${access}:${refresh}`);
    }),
    rememberEntry: vi.fn(async (side) => {
      calls.push(`remember:${side}`);
    }),
    clearCaches: vi.fn(() => {
      calls.push('clear');
    }),
    ...overrides,
  };
}

describe('BR-262f: Switch account is offered only to a FARMER + CUSTOMER account', () => {
  it('BR-262f: true when the account holds FARMER and CUSTOMER, in either order', () => {
    expect(canSwitchAccount([{ code: 'FARMER' }, { code: 'CUSTOMER' }])).toBe(true);
    expect(canSwitchAccount([{ code: 'CUSTOMER' }, { code: 'FARMER' }])).toBe(true);
    expect(canSwitchAccount([{ code: 'CUSTOMER' }, { code: 'FARMER_ADMIN' }, { code: 'FARMER' }])).toBe(true);
  });

  it('BR-262f: false for a single-role account, a staff account, FARMER_ADMIN + CUSTOMER, or nothing', () => {
    expect(canSwitchAccount([{ code: 'FARMER' }])).toBe(false);
    expect(canSwitchAccount([{ code: 'CUSTOMER' }])).toBe(false);
    expect(canSwitchAccount([{ code: 'SUPER_ADMIN' }])).toBe(false);
    expect(canSwitchAccount([{ code: 'FARMER_ADMIN' }, { code: 'CUSTOMER' }])).toBe(false);
    expect(canSwitchAccount([])).toBe(false);
    expect(canSwitchAccount(undefined)).toBe(false);
    expect(canSwitchAccount(null)).toBe(false);
  });

  it('BR-262f: the target is always the other side', () => {
    expect(switchTargetFor('FARMER')).toBe('CUSTOMER');
    expect(switchTargetFor('CUSTOMER')).toBe('FARMER');
  });
});

describe('BR-262f: performing the switch', () => {
  it('BR-262f: asks the server, then stores the new tokens, remembers the new side, clears the old caches', async () => {
    const s = steps();
    const result = await performAccountSwitch('CUSTOMER', s);
    expect(s.calls).toEqual(['switch:CUSTOMER', 'store:access-new:refresh-new', 'remember:CUSTOMER', 'clear']);
    expect(result.user.roles).toEqual([{ code: 'CUSTOMER' }]);
  });

  it('BR-262f: a refused switch (e.g. ROLE_NOT_HELD) stores nothing, remembers nothing and keeps the caches', async () => {
    const refused = new Error('ROLE_NOT_HELD');
    const s = steps({
      callSwitch: vi.fn(async () => {
        throw refused;
      }),
    });
    await expect(performAccountSwitch('FARMER', s)).rejects.toBe(refused);
    expect(s.storeTokens).not.toHaveBeenCalled();
    expect(s.rememberEntry).not.toHaveBeenCalled();
    expect(s.clearCaches).not.toHaveBeenCalled();
  });

  it('BR-262f: a server answer for a different role than asked is never adopted', async () => {
    const s = steps({
      callSwitch: vi.fn(async () => ({
        accessToken: 'a',
        refreshToken: 'r',
        user: { roles: [{ code: 'FARMER' }] },
      })),
    });
    await expect(performAccountSwitch('CUSTOMER', s)).rejects.toThrow();
    expect(s.storeTokens).not.toHaveBeenCalled();
  });

  it('BR-262f: does not store new tokens until follow-up /auth/me succeeds; restores old tokens and leaves caches untouched when /auth/me fails', async () => {
    const meError = new Error('503 Service Unavailable');
    const restoreTokens = vi.fn(async () => {
      s.calls.push('restore');
    });
    const activateSession = vi.fn((session: { accessToken: string }) => {
      s.calls.push(`activate:${session.accessToken}`);
    });
    const verifySession = vi.fn(async () => {
      s.calls.push('verify:/auth/me');
      throw meError;
    });
    const s = steps({
      activateSession,
      verifySession,
      restoreTokens,
    });

    await expect(performAccountSwitch('CUSTOMER', s)).rejects.toBe(meError);
    expect(s.calls).toEqual(['switch:CUSTOMER', 'activate:access-new', 'verify:/auth/me', 'restore']);
    expect(s.storeTokens).not.toHaveBeenCalled();
    expect(s.rememberEntry).not.toHaveBeenCalled();
    expect(s.clearCaches).not.toHaveBeenCalled();
  });

  it('BR-262f: stores tokens, remembers side and clears caches strictly after /auth/me succeeds', async () => {
    const restoreTokens = vi.fn(async () => {});
    const activateSession = vi.fn((session: { accessToken: string }) => {
      s.calls.push(`activate:${session.accessToken}`);
    });
    const verifySession = vi.fn(async () => {
      s.calls.push('verify:/auth/me');
    });
    const s = steps({
      activateSession,
      verifySession,
      restoreTokens,
    });

    await performAccountSwitch('CUSTOMER', s);
    expect(s.calls).toEqual([
      'switch:CUSTOMER',
      'activate:access-new',
      'verify:/auth/me',
      'store:access-new:refresh-new',
      'remember:CUSTOMER',
      'clear',
    ]);
    expect(restoreTokens).not.toHaveBeenCalled();
  });
});
