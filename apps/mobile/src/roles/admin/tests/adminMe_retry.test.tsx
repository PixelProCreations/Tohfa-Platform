/**
 * The admin dashboards used to call GET /auth/me once and swallow a failure, leaving `can` deny-all for the whole
 * session with no hint. useAdminMe retries with backoff, then reports 'error' so the shell can show a Retry; the
 * app returning to the foreground and the Retry button start it again. Plain-Node vitest with fake timers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s, hairlineWidth: 1 },
  Text: 'Text',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
}));
const fg = vi.hoisted(() => ({ cb: null as null | (() => void) }));
vi.mock('../permissions/foreground', () => ({
  subscribeToForeground: (cb: () => void) => {
    fg.cb = cb;
    return () => {
      fg.cb = null;
    };
  },
}));

import { useAdminMe, type AdminMeState } from '../permissions/useAdminMe';
import { AdminSessionErrorBanner } from '../screens/dashboard/AdminSessionErrorBanner';
import { t } from '../i18n';

type Me = { permissions: string[] };
let state!: AdminMeState<Me>;
function Probe({ load }: { load: () => Promise<Me> }): null {
  state = useAdminMe(load);
  return null;
}
async function mount(load: () => Promise<Me>): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<Probe load={load} />);
  });
  return tree;
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useAdminMe', () => {
  it('a first-try success is ready with the user', async () => {
    const load = vi.fn().mockResolvedValue({ permissions: ['inputs.catalog.view'] });
    await mount(load);
    expect(state.status).toBe('ready');
    expect(state.user?.permissions).toEqual(['inputs.catalog.view']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a failure is retried after 1s, 2s, 4s and a later success still gives the user (no silent deny-all)', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('net'))
      .mockRejectedValueOnce(new Error('net'))
      .mockResolvedValue({ permissions: ['pest.library.view'] });
    await mount(load);
    expect(state.status).toBe('loading');
    await advance(999);
    expect(load).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(load).toHaveBeenCalledTimes(2);
    await advance(2000);
    expect(load).toHaveBeenCalledTimes(3);
    expect(state.status).toBe('ready');
    expect(state.user?.permissions).toEqual(['pest.library.view']);
  });

  it('when every attempt fails the status is error (never ready with an empty list), and it stops retrying alone', async () => {
    const load = vi.fn().mockRejectedValue(new Error('net'));
    await mount(load);
    await advance(1000 + 2000 + 4000);
    expect(load).toHaveBeenCalledTimes(4);
    expect(state.status).toBe('error');
    expect(state.user).toBeNull();
    await advance(60_000);
    expect(load).toHaveBeenCalledTimes(4);
  });

  it('Retry and returning to the foreground restart the loop only from the error state', async () => {
    const load = vi.fn().mockRejectedValue(new Error('net'));
    await mount(load);
    state.retry(); // still loading: no-op
    await advance(7000);
    expect(state.status).toBe('error');
    expect(load).toHaveBeenCalledTimes(4);

    load.mockResolvedValue({ permissions: ['x.y'] });
    await act(async () => {
      fg.cb?.();
    });
    expect(load).toHaveBeenCalledTimes(5);
    expect(state.status).toBe('ready');
    expect(state.user?.permissions).toEqual(['x.y']);
  });
});

describe('AdminSessionErrorBanner and the three dashboards', () => {
  it('says what failed and Retry calls back', async () => {
    const onRetry = vi.fn();
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(<AdminSessionErrorBanner onRetry={onRetry} />);
    });
    const texts = tree.root.findAll((n) => (n.type as unknown) === 'Text').flatMap((n: ReactTestInstance) => n.children);
    expect(texts).toContain(t('adminSession.loadError'));
    expect(texts).toContain(t('async.retry'));
    const btn = tree.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'adminSession.retry')[0]!;
    await act(async () => {
      (btn.props.onPress as () => void)();
    });
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('the Tohfa, Super and Farmer Admin dashboards load /me through useAdminMe and show the banner on error', () => {
    const dir = join(__dirname, '../screens/dashboard');
    for (const f of ['TohfaAdminDashboardScreen.tsx', 'SuperAdminDashboardScreen.tsx', 'FarmerAdminDashboardScreen.tsx']) {
      const src = readFileSync(join(dir, f), 'utf8');
      expect(src, f).toContain('useAdminMe<UserMe>(fetchMe)');
      expect(src, f).toMatch(/meStatus === 'error' \? <AdminSessionErrorBanner onRetry=\{retryMe\} \/> : null/);
      expect(src, f).not.toMatch(/fetchMe\(\)\s*\.then/);
      expect(src, f).not.toContain('.catch(() => {})');
    }
  });
});
