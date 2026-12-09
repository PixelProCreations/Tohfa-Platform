/**
 * BR-256: the admin API layer for the diary taxonomy list (read-only in the app: the Add Activity Category flow
 * was removed, so the create hook and its refetch rules went with it). Hooks cannot be rendered in plain Node,
 * so useAdminMutation and useQueryClient are mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ adminGet: vi.fn(), adminPost: vi.fn(), adminPatch: vi.fn(), adminDelete: vi.fn() }));
vi.mock('../api/http', () => http);

const captured = vi.hoisted(() => ({ configs: [] as { mutationFn: (v: unknown) => Promise<unknown>; invalidates?: readonly unknown[] }[] }));
const queryClient = vi.hoisted(() => ({ invalidateQueries: vi.fn() }));
vi.mock('../api/hooks', () => ({
  useAdminMutation: (config: { mutationFn: (v: unknown) => Promise<unknown>; invalidates?: readonly unknown[] }) => {
    captured.configs.push(config);
    return { mutate: vi.fn() };
  },
  useAdminQuery: vi.fn(),
  useCursorList: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => queryClient }));

import { DIARY_TAXONOMY_MODULE, listDiaryCategories, produceKeys } from '../api/produce';
import { adminKeys } from '../api/queryKeys';

beforeEach(() => {
  vi.clearAllMocks();
  captured.configs.length = 0;
});

describe('BR-256: listDiaryCategories', () => {
  it('GETs /admin/diary/categories and returns the body as sent', async () => {
    const body = { categories: [{ key: 'sowing', name: 'Sowing', subActivities: [] }] };
    http.adminGet.mockResolvedValue(body);
    const signal = new AbortController().signal;
    await expect(listDiaryCategories(signal)).resolves.toBe(body);
    expect(http.adminGet).toHaveBeenCalledWith('/admin/diary/categories', undefined, signal);
  });

  it('its query key sits under the diary taxonomy module prefix, so invalidating the module refetches it', () => {
    const key = produceKeys.diaryCategories();
    const prefix = adminKeys.module(DIARY_TAXONOMY_MODULE);
    expect(key.slice(0, prefix.length)).toEqual([...prefix]);
  });
});
