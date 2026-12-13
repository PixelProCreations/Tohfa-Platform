/**
 * BR-58: the admin API layer for PATCH /admin/platform-events/{id}. (The BR-45 diary category edit tests were
 * removed with the Add/Edit Activity Category flow.) Hooks cannot be rendered in plain Node, so
 * useAdminMutation / useQueryClient are mocked and the hooks' own wiring is what is asserted.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ adminGet: vi.fn(), adminPost: vi.fn(), adminPatch: vi.fn(), adminDelete: vi.fn() }));
vi.mock('../api/http', () => http);

type Config = { mutationFn: (v: unknown) => Promise<unknown>; invalidates?: readonly unknown[] };
const captured = vi.hoisted(() => ({ configs: [] as Config[] }));
const queryClient = vi.hoisted(() => ({ invalidateQueries: vi.fn() }));
vi.mock('../api/hooks', () => ({
  useAdminMutation: (config: Config) => {
    captured.configs.push(config);
    return { mutate: vi.fn() };
  },
  useAdminQuery: vi.fn(),
  useCursorList: vi.fn(),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => queryClient }));

import { PLATFORM_EVENTS_MODULE, updatePlatformEvent } from '../api/produce';
import { useUpdatePlatformEvent } from '../api/produceHooks';
import { adminKeys } from '../api/queryKeys';

beforeEach(() => {
  vi.clearAllMocks();
  captured.configs.length = 0;
});

describe('BR-58: updatePlatformEvent', () => {
  it('PATCHes /admin/platform-events/{id} with exactly the body given', async () => {
    http.adminPatch.mockResolvedValue({});
    await updatePlatformEvent('ev-1', { title: 'New', startTime: null });
    expect(http.adminPatch).toHaveBeenCalledWith('/admin/platform-events/ev-1', { title: 'New', startTime: null });
  });

  it('its hook invalidates the platform events module', () => {
    useUpdatePlatformEvent();
    expect(captured.configs[0]!.invalidates).toEqual([adminKeys.module(PLATFORM_EVENTS_MODULE)]);
  });
});
