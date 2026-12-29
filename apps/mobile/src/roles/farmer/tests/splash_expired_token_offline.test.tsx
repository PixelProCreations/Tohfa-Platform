/**
 * A1, the farmer's own experience: the app is opened with an expired access token and no internet (or a
 * server outage). GET /auth/me answers 401, the client tries to refresh, and the refresh cannot reach a
 * decision. The farmer must see Retry — not RoleSelection — and still be signed in afterwards.
 *
 * Unlike splash_session_check.test.tsx, nothing between the screen and `fetch` is mocked here: the real
 * farmer auth API and the real shared client (refresh included) run, with only `fetch` stubbed.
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
    Animated: { Value: AnimatedValue, View: 'Animated.View', timing: anim, loop: anim, sequence: anim, delay: anim },
    Easing: { out: () => undefined, in: () => undefined, cubic: undefined, quad: undefined },
    Image: 'Image',
    Platform: { OS: 'ios', select: (o: Record<string, unknown>) => o['ios'] ?? o['default'] },
    StyleSheet: { create: (s: Record<string, unknown>) => s, absoluteFill: {}, flatten: (s: unknown) => s },
    Text: 'Text',
    View: 'View',
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('@tohfa/mobile-ui', () => ({ ErrorState: 'ErrorState', ScreenStatusBar: 'ScreenStatusBar' }));
vi.mock('../screens/auth/GradientOverlay', () => ({ GradientOverlay: 'GradientOverlay' }));
vi.mock('../assets/tohfa-logo.png', () => ({ default: 1 }));
vi.mock('../assets/splash-bg.jpg', () => ({ default: 2 }));
vi.mock('../../../shell/auth/entryRole', () => ({
  readEntryRole: async () => null,
  rolesForSession: (_e: unknown, roles: unknown[]) => roles,
}));

/** The phone's secure store: one copy shared by the splash's token read and the client's refresh. */
const disk = vi.hoisted(() => ({
  tokens: null as { accessToken: string; refreshToken: string } | null,
}));
vi.mock('../storage/tokenStorage', () => {
  const tokenStorage = {
    getTokens: async () => disk.tokens,
    setTokens: async (t: { accessToken: string; refreshToken: string }) => {
      disk.tokens = t;
    },
    clearTokens: async () => {
      disk.tokens = null;
    },
  };
  return {
    tokenStorage,
    getAccessToken: async () => disk.tokens?.accessToken ?? null,
    clearTokens: tokenStorage.clearTokens,
  };
});

import { SplashScreen } from '../screens/auth/SplashScreen';
import { configureTokenStorage, setAccessToken, setOnAuthFailure } from '../../../shell/api/client';
import { tokenStorage } from '../storage/tokenStorage';

const realFetch = global.fetch;
const SPLASH_DELAY_MS = 1300;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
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

let onAuthFailure: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.useFakeTimers();
  disk.tokens = { accessToken: 'expired', refreshToken: 'refresh-1' };
  configureTokenStorage(tokenStorage);
  setAccessToken('expired');
  onAuthFailure = vi.fn();
  setOnAuthFailure(onAuthFailure);
});

afterEach(() => {
  global.fetch = realFetch;
  setAccessToken(null);
  configureTokenStorage(null);
  setOnAuthFailure(null);
  vi.useRealTimers();
});

describe('cold start with an expired token and a bad network', () => {
  it.each([
    ['no internet', async (): Promise<Response> => Promise.reject(new TypeError('Network request failed'))],
    ['a server outage (503)', async (): Promise<Response> => json(503, { type: 'about:blank', title: 'x', status: 503, code: 'INTERNAL' })],
  ])('%s during the refresh: Retry is shown, the farmer stays signed in', async (_label, refreshAnswer) => {
    global.fetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('/auth/refresh')) return refreshAnswer();
      return json(401, { type: 'about:blank', title: 'Unauthorized', status: 401, code: 'UNAUTHENTICATED' });
    }) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    const tree = await mount(onNavigate);
    await advance(SPLASH_DELAY_MS);
    await advance(10);

    expect(onNavigate).not.toHaveBeenCalledWith('RoleSelection');
    expect(tree.root.findAll((n) => (n.type as unknown) === 'ErrorState')).toHaveLength(1);
    expect(disk.tokens).toEqual({ accessToken: 'expired', refreshToken: 'refresh-1' });
    expect(onAuthFailure).not.toHaveBeenCalled();
  });

  it('the refresh token really is rejected (401): RoleSelection, signed out', async () => {
    global.fetch = vi.fn(async () =>
      json(401, { type: 'about:blank', title: 'Unauthorized', status: 401, code: 'UNAUTHENTICATED' }),
    ) as unknown as typeof fetch;

    const onNavigate = vi.fn();
    await mount(onNavigate);
    await advance(SPLASH_DELAY_MS);
    await advance(10);

    expect(onNavigate).toHaveBeenCalledWith('RoleSelection');
    expect(disk.tokens).toBeNull();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });
});
