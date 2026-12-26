/**
 * Splash session check: a slow or failing network must not sign a farmer out.
 *
 * Before: one 1.5 s timeout was raced against BOTH reading the stored token and
 * GET /auth/me (which on a cold start includes the client's normal 401 ->
 * refresh -> retry). On a slow network the timeout won and a signed-in farmer
 * was sent to RoleSelection ("Join TOHFA"); any error did the same.
 *
 * Now:
 *  - RoleSelection only when there is no stored token, or the server rejects
 *    the session (401 after the client's normal refresh);
 *  - a slow answer is waited for;
 *  - no internet, a timeout or a server error keep the session (the token is
 *    never deleted) and show a Retry state; Retry checks again.
 *
 * Plain Node + react-test-renderer with fake timers, native modules mocked.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';

vi.mock('react-native', () => {
  class AnimatedValue {
    constructor(public v: number) {}
    interpolate(): number {
      return 0;
    }
  }
  const anim = () => ({ start: () => undefined, stop: () => undefined });
  return {
    Animated: {
      Value: AnimatedValue,
      View: 'Animated.View',
      timing: anim,
      loop: anim,
      sequence: anim,
      delay: anim,
    },
    Easing: { out: () => undefined, in: () => undefined, cubic: undefined, quad: undefined },
    Image: 'Image',
    StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
    Text: 'Text',
    View: 'View',
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({
  ErrorState: 'ErrorState',
  ScreenStatusBar: 'ScreenStatusBar',
}));
vi.mock('../screens/auth/GradientOverlay', () => ({ GradientOverlay: 'GradientOverlay' }));
vi.mock('../assets/tohfa-logo.png', () => ({ default: 1 }));
vi.mock('../assets/splash-bg.jpg', () => ({ default: 2 }));

const auth = vi.hoisted(() => ({ fetchMe: vi.fn(), resolveRouteAfterAuth: vi.fn() }));
vi.mock('../api/auth', () => auth);
const store = vi.hoisted(() => ({ getAccessToken: vi.fn(), clearTokens: vi.fn() }));
vi.mock('../storage/tokenStorage', () => store);
vi.mock('../../../shell/auth/entryRole', () => ({
  readEntryRole: async () => null,
  rolesForSession: (_e: unknown, roles: unknown[]) => roles,
}));

import { SplashScreen } from '../screens/auth/SplashScreen';
import { ApiError, NetworkError } from '../../../shell/api/client';
import { t } from '../../../i18n/farmer';

const ME = { id: 'u-1', roles: [{ code: 'FARMER' }] };

/** The splash waits this long before checking (its brand animation); generous on purpose. */
const SPLASH_DELAY_MS = 1300;

function apiError(status: number, code: string): ApiError {
  return new ApiError({ type: 'about:blank', title: 'x', status, code } as never);
}

async function mount(onNavigate: ReturnType<typeof vi.fn>): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<SplashScreen onNavigate={onNavigate} />);
  });
  return tree;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const retryStates = (tree: renderer.ReactTestRenderer) =>
  tree.root.findAll((n) => (n.type as unknown) === 'ErrorState');

beforeEach(() => {
  vi.useFakeTimers();
  auth.fetchMe.mockReset();
  auth.resolveRouteAfterAuth.mockReset();
  auth.resolveRouteAfterAuth.mockReturnValue({ name: 'MainTabs', params: undefined });
  store.getAccessToken.mockReset();
  store.clearTokens.mockReset();
  store.getAccessToken.mockResolvedValue('stored-token');
});

afterEach(() => {
  vi.useRealTimers();
});

describe('Splash: who goes to RoleSelection', () => {
  it('no stored token -> RoleSelection', async () => {
    store.getAccessToken.mockResolvedValue(null);
    const onNavigate = vi.fn();
    await mount(onNavigate);
    await advance(SPLASH_DELAY_MS);
    expect(onNavigate).toHaveBeenCalledWith('RoleSelection');
    expect(auth.fetchMe).not.toHaveBeenCalled();
  });

  it('the server rejects the session (401 after the normal refresh) -> RoleSelection', async () => {
    auth.fetchMe.mockRejectedValue(apiError(401, 'UNAUTHENTICATED'));
    const onNavigate = vi.fn();
    const tree = await mount(onNavigate);
    await advance(SPLASH_DELAY_MS);
    expect(onNavigate).toHaveBeenCalledWith('RoleSelection');
    expect(retryStates(tree)).toHaveLength(0);
  });

  it('a valid session goes to its home screen', async () => {
    auth.fetchMe.mockResolvedValue(ME);
    const onNavigate = vi.fn();
    await mount(onNavigate);
    await advance(SPLASH_DELAY_MS);
    expect(onNavigate).toHaveBeenCalledWith('MainTabs', undefined);
  });
});

describe('Splash: a slow or failing network keeps the session', () => {
  it('a slow /auth/me (3 s) is waited for; the farmer is not sent to RoleSelection', async () => {
    auth.fetchMe.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(ME), 3000)));
    const onNavigate = vi.fn();
    await mount(onNavigate);
    await advance(SPLASH_DELAY_MS + 2000);
    expect(onNavigate).not.toHaveBeenCalled();
    await advance(1500);
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate).toHaveBeenCalledWith('MainTabs', undefined);
  });

  it('a slow token read (2 s) is waited for too', async () => {
    store.getAccessToken.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve('stored-token'), 2000)),
    );
    auth.fetchMe.mockResolvedValue(ME);
    const onNavigate = vi.fn();
    await mount(onNavigate);
    await advance(SPLASH_DELAY_MS + 2500);
    expect(onNavigate).toHaveBeenCalledWith('MainTabs', undefined);
    expect(onNavigate).not.toHaveBeenCalledWith('RoleSelection');
  });

  it.each([
    ['no internet', () => new NetworkError(new TypeError('Network request failed'), 'offline')],
    ['a timeout', () => new NetworkError(new Error('aborted'), 'timeout')],
    ['a server error (500)', () => apiError(500, 'INTERNAL')],
    ['a gateway error (503)', () => apiError(503, 'INTERNAL')],
  ])('%s shows Retry, keeps the token, and Retry checks again', async (_label, makeError) => {
    auth.fetchMe.mockRejectedValueOnce(makeError()).mockResolvedValueOnce(ME);
    const onNavigate = vi.fn();
    const tree = await mount(onNavigate);
    await advance(SPLASH_DELAY_MS);

    expect(onNavigate).not.toHaveBeenCalled();
    expect(store.clearTokens).not.toHaveBeenCalled();
    const retry = retryStates(tree);
    expect(retry).toHaveLength(1);
    expect(retry[0]!.props.title).toBe(t('farmer.auth.splash.retryTitle'));
    expect(retry[0]!.props.retryTitle).toBe(t('farmer.auth.splash.retry'));

    await act(async () => {
      retry[0]!.props.onRetry();
    });
    await advance(10);
    expect(auth.fetchMe).toHaveBeenCalledTimes(2);
    expect(onNavigate).toHaveBeenCalledWith('MainTabs', undefined);
    expect(onNavigate).not.toHaveBeenCalledWith('RoleSelection');
  });

  it('a check that never answers ends in Retry, not RoleSelection', async () => {
    auth.fetchMe.mockImplementation(() => new Promise(() => undefined));
    const onNavigate = vi.fn();
    const tree = await mount(onNavigate);
    await advance(SPLASH_DELAY_MS + 60_000);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(retryStates(tree)).toHaveLength(1);
    expect(store.clearTokens).not.toHaveBeenCalled();
  });

  it('the retry strings have Tamil translations', async () => {
    const { setLocale } = await import('../../../i18n/farmer');
    setLocale('ta');
    try {
      for (const key of ['farmer.auth.splash.retryTitle', 'farmer.auth.splash.retryMessage', 'farmer.auth.splash.retry'] as const) {
        expect(t(key)).not.toBe(key);
        expect(t(key)).not.toMatch(/[A-Za-z]{4,}/);
      }
    } finally {
      setLocale('en');
    }
  });
});
