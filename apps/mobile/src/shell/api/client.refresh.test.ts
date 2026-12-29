/**
 * A1: an expired access token plus a bad network must not sign anyone out.
 *
 * Before: refreshAuthTokens() cleared the stored tokens and called onAuthFailure on ANY failure of
 * POST /auth/refresh — no internet, a timeout, a 5xx — and the refresh call had no timeout at all. The
 * original request then failed with its own 401, which every screen reads as "signed out".
 *
 * Now (docs/openapi.yaml refreshToken: 401 is the only documented rejection of a refresh token):
 *  - no refresh token, or the server answers 401  -> tokens cleared, onAuthFailure once, the request
 *    fails with 401 (signed out, as before);
 *  - offline / timeout (DEFAULT_TIMEOUT_MS)        -> tokens kept, no onAuthFailure, the request fails
 *    with a NetworkError (offline / timeout), never a 401;
 *  - 429 / 5xx                                     -> tokens kept, no onAuthFailure, the request fails
 *    with an ApiError carrying the server's status (429 / 5xx), never a 401;
 *  - concurrent 401s still share ONE refresh call, whatever its outcome.
 *
 * Driven through request(), the call every screen makes, with only `fetch` stubbed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  DEFAULT_TIMEOUT_MS,
  NetworkError,
  configureTokenStorage,
  getAccessToken,
  refreshAuthTokens,
  request,
  setAccessToken,
  setOnAuthFailure,
  type StoredAuthTokens,
  type TokenStorageLike,
} from './client';

const realFetch = global.fetch;

const EXPIRED = 'expired-access';
const REFRESH = 'refresh-1';

function memoryStore(initial: StoredAuthTokens | null): TokenStorageLike & { current: StoredAuthTokens | null } {
  const store = {
    current: initial,
    getTokens: async () => store.current,
    setTokens: async (tokens: StoredAuthTokens) => {
      store.current = tokens;
    },
    clearTokens: async () => {
      store.current = null;
    },
  };
  return store;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': status >= 400 ? 'application/problem+json' : 'application/json' },
  });
}

const unauthorized = (): Response =>
  json(401, { type: 'about:blank', title: 'Unauthorized', status: 401, code: 'UNAUTHENTICATED' });

type RefreshAnswer = (init: RequestInit | undefined) => Promise<Response>;

/** Data endpoints answer 401 to the expired token and 200 to a new one; /auth/refresh answers `refresh`. */
function stubFetch(refresh: RefreshAnswer): { refreshCalls: () => number; fetchMock: ReturnType<typeof vi.fn> } {
  let refreshCalls = 0;
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).includes('/auth/refresh')) {
      refreshCalls += 1;
      return refresh(init);
    }
    const auth = ((init?.headers ?? {}) as Record<string, string>)['Authorization'];
    if (auth === `Bearer ${EXPIRED}`) return unauthorized();
    return json(200, { ok: true });
  });
  global.fetch = fetchMock as unknown as typeof fetch;
  return { refreshCalls: () => refreshCalls, fetchMock };
}

let store: ReturnType<typeof memoryStore>;
let onAuthFailure: ReturnType<typeof vi.fn>;

beforeEach(() => {
  store = memoryStore({ accessToken: EXPIRED, refreshToken: REFRESH });
  configureTokenStorage(store);
  setAccessToken(EXPIRED);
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

function expectSignedIn(): void {
  expect(store.current).toEqual({ accessToken: EXPIRED, refreshToken: REFRESH });
  expect(onAuthFailure).not.toHaveBeenCalled();
}

describe('refresh fails for a network or server reason: the user stays signed in', () => {
  it('offline: the request fails as offline (not 401), tokens are kept, nobody is signed out', async () => {
    stubFetch(async () => {
      throw new TypeError('Network request failed');
    });
    const err = await request('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).reason).toBe('offline');
    expectSignedIn();
    expect(getAccessToken()).toBe(EXPIRED);
  });

  it('5xx: the request fails with the server status (503), not 401; tokens are kept', async () => {
    stubFetch(async () => json(503, { type: 'about:blank', title: 'Unavailable', status: 503, code: 'INTERNAL' }));
    const err = await request('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
    expectSignedIn();
  });

  it('5xx with a non-JSON gateway page is still a server error, not a sign-out', async () => {
    stubFetch(async () => new Response('<html>Bad gateway</html>', { status: 502 }));
    const err = await request('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(502);
    expectSignedIn();
  });

  it('429: the request fails as rate limited, not 401; tokens are kept', async () => {
    stubFetch(async () =>
      json(429, { type: 'about:blank', title: 'Too many', status: 429, code: 'RATE_LIMITED' }),
    );
    const err = await request('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(429);
    expect((err as ApiError).code).toBe('RATE_LIMITED');
    expectSignedIn();
  });

  it('after the network comes back, the same request refreshes and succeeds', async () => {
    let online = false;
    stubFetch(async () => {
      if (!online) throw new TypeError('Network request failed');
      return json(200, { accessToken: 'new-access', refreshToken: 'refresh-2' });
    });
    await expect(request('/auth/me')).rejects.toBeInstanceOf(NetworkError);
    online = true;
    await expect(request('/auth/me')).resolves.toEqual({ ok: true });
    expect(store.current).toEqual({ accessToken: 'new-access', refreshToken: 'refresh-2' });
    expect(onAuthFailure).not.toHaveBeenCalled();
  });
});

describe('refresh token missing or rejected: signed out, as before', () => {
  it('401 from /auth/refresh: tokens cleared, onAuthFailure once, the request fails with 401', async () => {
    stubFetch(async () => unauthorized());
    const err = await request('/auth/me').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(401);
    expect(store.current).toBeNull();
    expect(getAccessToken()).toBeNull();
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('no refresh token stored: no refresh call, signed out', async () => {
    store.current = null;
    const { refreshCalls } = stubFetch(async () => json(200, {}));
    const err = await request('/auth/me').catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(401);
    expect(refreshCalls()).toBe(0);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('refreshAuthTokens() itself: null on rejection, throws (keeping tokens) on a network failure', async () => {
    stubFetch(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(refreshAuthTokens()).rejects.toBeInstanceOf(NetworkError);
    expectSignedIn();

    stubFetch(async () => unauthorized());
    await expect(refreshAuthTokens()).resolves.toBeNull();
    expect(store.current).toBeNull();
  });
});

describe('concurrent 401s share one refresh, whatever its outcome', () => {
  it('three requests while offline: one refresh call, all three fail as offline, nobody signed out', async () => {
    const { refreshCalls } = stubFetch(async () => {
      throw new TypeError('Network request failed');
    });
    const results = await Promise.all(
      ['/auth/me', '/farmers/me', '/listings'].map((p) => request(p).catch((e: unknown) => e)),
    );
    expect(refreshCalls()).toBe(1);
    for (const r of results) expect(r).toBeInstanceOf(NetworkError);
    expectSignedIn();
  });

  it('three requests and the refresh is rejected: one refresh call, one sign-out, all three 401', async () => {
    const { refreshCalls } = stubFetch(async () => unauthorized());
    const results = await Promise.all(
      ['/auth/me', '/farmers/me', '/listings'].map((p) => request(p).catch((e: unknown) => e)),
    );
    expect(refreshCalls()).toBe(1);
    for (const r of results) expect((r as ApiError).status).toBe(401);
    expect(onAuthFailure).toHaveBeenCalledTimes(1);
  });

  it('three requests and the refresh succeeds: one refresh call, all three retried with the new token', async () => {
    const { refreshCalls } = stubFetch(async () => json(200, { accessToken: 'new-access', refreshToken: 'refresh-2' }));
    const results = await Promise.all(['/auth/me', '/farmers/me', '/listings'].map((p) => request(p)));
    expect(refreshCalls()).toBe(1);
    expect(results).toEqual([{ ok: true }, { ok: true }, { ok: true }]);
    expect(onAuthFailure).not.toHaveBeenCalled();
  });
});

// Last on purpose: without a timeout a hung refresh never settles, and the shared single-flight promise
// would then block every later test in this file.
describe('the refresh call has a timeout', () => {
  it(`timeout: the refresh call gives up after DEFAULT_TIMEOUT_MS (${DEFAULT_TIMEOUT_MS} ms) and the request fails as a timeout`, async () => {
    vi.useFakeTimers();
    const { fetchMock } = stubFetch(
      (init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    let settled: unknown = 'pending';
    const pending = request('/auth/me').then(
      () => 'resolved',
      (e: unknown) => e,
    );
    void pending.then((v) => {
      settled = v;
    });

    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS - 1);
    expect(settled).toBe('pending');
    const refreshInit = fetchMock.mock.calls.find((c) => String(c[0]).includes('/auth/refresh'))?.[1] as RequestInit;
    expect(refreshInit.signal).toBeDefined();

    await vi.advanceTimersByTimeAsync(1);
    const err = await pending;
    expect(err).toBeInstanceOf(NetworkError);
    expect((err as NetworkError).reason).toBe('timeout');
    expectSignedIn();
  });
});
