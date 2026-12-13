/**
 * BR-45: the diary taxonomy edit calls (PATCH category, PATCH sub-activity, POST sub-activity) and their hooks.
 * Each hook refetches the diary taxonomy after success AND failure, like useCreateDiaryActivities, so a half-applied
 * edit never leaves Farm Data showing a list the server no longer has.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const http = vi.hoisted(() => ({
  adminGet: vi.fn(),
  adminPost: vi.fn(),
  adminPatch: vi.fn(),
  adminPut: vi.fn(),
  adminDelete: vi.fn(),
}));
vi.mock('../api/http', () => http);

import { DIARY_TAXONOMY_MODULE, createDiarySubActivity, updateDiaryCategory, updateDiarySubActivity } from '../api/produce';
import { useCreateDiarySubActivity, useUpdateDiaryCategory, useUpdateDiarySubActivity } from '../api/produceHooks';
import { adminKeys } from '../api/queryKeys';

beforeEach(() => {
  for (const f of Object.values(http)) f.mockReset();
});

describe('BR-45: diary taxonomy edit requests', () => {
  it('updateDiaryCategory PATCHes /admin/diary/categories/{key} with exactly the body given', async () => {
    http.adminPatch.mockResolvedValue({ key: 'land_preparation' });
    await updateDiaryCategory('land_preparation', { name: 'Soil' });
    expect(http.adminPatch).toHaveBeenCalledWith('/admin/diary/categories/land_preparation', { name: 'Soil' });
  });

  it('updateDiarySubActivity PATCHes /admin/diary/sub-activities/{key}, encoding the dotted key', async () => {
    http.adminPatch.mockResolvedValue({ key: 'a.b', cropIds: [] });
    await updateDiarySubActivity('land_preparation.ploughing', { name: 'Deep', cropIds: [] });
    expect(http.adminPatch).toHaveBeenCalledWith('/admin/diary/sub-activities/land_preparation.ploughing', { name: 'Deep', cropIds: [] });
    await updateDiarySubActivity('odd key/1', { isActive: false });
    expect(http.adminPatch).toHaveBeenLastCalledWith('/admin/diary/sub-activities/odd%20key%2F1', { isActive: false });
  });

  it('createDiarySubActivity POSTs /admin/diary/categories/{categoryKey}/sub-activities', async () => {
    http.adminPost.mockResolvedValue({ key: 'land_preparation.mulching', cropIds: ['c-1'] });
    const out = await createDiarySubActivity('land_preparation', {
      key: 'land_preparation.mulching',
      name: 'Mulching',
      sortOrder: 3,
      cropIds: ['c-1'],
    });
    expect(http.adminPost).toHaveBeenCalledWith('/admin/diary/categories/land_preparation/sub-activities', {
      key: 'land_preparation.mulching',
      name: 'Mulching',
      sortOrder: 3,
      cropIds: ['c-1'],
    });
    expect(out.cropIds).toEqual(['c-1']);
  });
});

describe('BR-45: diary taxonomy edit hooks', () => {
  function mountHook<T>(useHook: () => T): { client: QueryClient; hook: () => T } {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
    let latest!: T;
    function Probe(): null {
      latest = useHook();
      return null;
    }
    act(() => {
      renderer.create(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });
    return { client, hook: () => latest };
  }

  it.each([
    ['success', () => Promise.resolve({})],
    ['error', () => Promise.reject(new Error('409'))],
  ] as const)('all three invalidate the diary taxonomy module on %s', async (_label, outcome) => {
    http.adminPatch.mockImplementation(outcome);
    http.adminPost.mockImplementation(outcome);
    const run = [
      { use: useUpdateDiaryCategory, vars: { key: 'k', body: { name: 'n' } } },
      { use: useUpdateDiarySubActivity, vars: { key: 'k.s', body: { name: 'n' } } },
      { use: useCreateDiarySubActivity, vars: { categoryKey: 'k', body: { key: 'k.n', name: 'n', sortOrder: 0 } } },
    ] as const;
    for (const r of run) {
      const { client, hook } = mountHook(() => (r.use as () => { mutateAsync: (v: unknown) => Promise<unknown> })());
      const invalidate = vi.spyOn(client, 'invalidateQueries');
      await act(async () => {
        await hook()
          .mutateAsync(r.vars)
          .catch(() => undefined);
      });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.module(DIARY_TAXONOMY_MODULE) });
    }
  });
});
