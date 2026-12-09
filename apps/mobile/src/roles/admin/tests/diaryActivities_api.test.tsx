/**
 * POST /admin/diary/activities: the request wrapper and its mutation hook. The hook refetches the diary taxonomy
 * (the Farm Data Diary tab list) after success AND after a failure, so a failed save never leaves a stale list.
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

import { createDiaryActivities, produceKeys, DIARY_TAXONOMY_MODULE, type DiarySubActivityDto } from '../api/produce';
import { useCreateDiaryActivities } from '../api/produceHooks';
import { adminKeys } from '../api/queryKeys';

const BODY = { category: { name: 'Land prep' }, activities: [{ name: 'Ploughing' }], cropIds: ['crop-1'] };

beforeEach(() => {
  for (const f of Object.values(http)) f.mockReset();
});

describe('createDiaryActivities', () => {
  it('POSTs the body unchanged to /admin/diary/activities', async () => {
    http.adminPost.mockResolvedValue({ category: { key: 'land-prep', created: true }, activities: [] });
    const result = await createDiaryActivities(BODY);
    expect(http.adminPost).toHaveBeenCalledWith('/admin/diary/activities', BODY);
    expect(result.category?.created).toBe(true);
  });

  it('the sub-activity DTO carries an optional cropIds', () => {
    const sub: DiarySubActivityDto = { key: 'k', categoryKey: 'c', name: 'n', nameTa: null, sortOrder: 0, isActive: true, cropIds: [] };
    expect(sub.cropIds).toEqual([]);
  });
});

describe('useCreateDiaryActivities', () => {
  function mountHook(): { client: QueryClient; mutation: () => ReturnType<typeof useCreateDiaryActivities> } {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
    let latest!: ReturnType<typeof useCreateDiaryActivities>;
    function Probe(): null {
      latest = useCreateDiaryActivities();
      return null;
    }
    act(() => {
      renderer.create(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      );
    });
    return { client, mutation: () => latest };
  }

  it.each([
    ['success', () => http.adminPost.mockResolvedValue({ category: { key: 'land-prep' }, activities: [] })],
    ['error', () => http.adminPost.mockRejectedValue(new Error('409'))],
  ] as const)('invalidates the diary taxonomy queries on %s', async (_label, arrange) => {
    arrange();
    const { client, mutation } = mountHook();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    await act(async () => {
      await mutation()
        .mutateAsync(BODY)
        .catch(() => undefined);
    });
    expect(http.adminPost).toHaveBeenCalledWith('/admin/diary/activities', BODY);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: adminKeys.module(DIARY_TAXONOMY_MODULE) });
    // The module key is a prefix of the Farm Data diary list key, so that list refetches.
    expect(produceKeys.diaryCategories().slice(0, 2)).toEqual([...adminKeys.module(DIARY_TAXONOMY_MODULE)]);
  });
});
