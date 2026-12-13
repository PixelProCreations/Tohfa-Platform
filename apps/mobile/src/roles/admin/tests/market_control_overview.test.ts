/**
 * BR-296: the Super Admin Market Control read (api/marketControlHooks.ts
 * fetchMarketOverview) over every active warehouse.
 *
 * It used Promise.all over two reads per warehouse, so one warehouse answering
 * 403 / 404 / 500 failed the whole card. Like the writes (runFanOut), it now
 * keeps the warehouses that loaded and names the ones that did not; it fails
 * outright only when no warehouse loaded.
 *
 * Pure: plain Node, the API modules mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getMarketStatus: vi.fn(),
  listMarketSchedules: vi.fn(),
  listAllWarehouses: vi.fn(),
}));
vi.mock('../api/marketControl', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getMarketStatus: api.getMarketStatus,
  listMarketSchedules: api.listMarketSchedules,
}));
vi.mock('../api/warehouseList', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listAllWarehouses: api.listAllWarehouses,
}));

import { fetchMarketOverview } from '../api/marketControlHooks';

const W1 = { id: 'w1', name: 'Ooty Main', isActive: true };
const W2 = { id: 'w2', name: 'Coonoor Sub', isActive: true };
const W3 = { id: 'w3', name: 'Kotagiri Sub', isActive: true };

function status(warehouseId: string, isMarketOpen: boolean) {
  return { warehouseId, isMarketOpen };
}
function schedule(id: string, warehouseId: string) {
  return { id, warehouseId, mode: 'OPEN', scheduleDate: '2026-12-12', scheduleTime: '06:00', repeatRule: 'ONE_TIME', isActive: true, notes: null };
}
function problem(status: number): Error {
  return Object.assign(new Error(`HTTP ${status}`), { status });
}

const signal = new AbortController().signal;

beforeEach(() => {
  vi.clearAllMocks();
  api.listAllWarehouses.mockResolvedValue([W1, W2, W3]);
  api.getMarketStatus.mockImplementation(async (id: string) => status(id, true));
  api.listMarketSchedules.mockImplementation(async (id: string) => ({ items: [schedule(`s-${id}`, id)] }));
});

describe('BR-296: Market Control overview read tolerates a failing warehouse', () => {
  it('BR-296: every warehouse loads -> all statuses and schedules, nothing marked failed', async () => {
    const overview = await fetchMarketOverview(signal);
    expect(overview.warehouseIds).toEqual(['w1', 'w2', 'w3']);
    expect(overview.statuses.map((s) => s.warehouseId)).toEqual(['w1', 'w2', 'w3']);
    expect(overview.schedules.map((s) => s.id)).toEqual(['s-w1', 's-w2', 's-w3']);
    expect(overview.failedWarehouses).toEqual([]);
  });

  it('BR-296: one warehouse 403 / 404 / 500 keeps the others and names the failed one', async () => {
    for (const code of [403, 404, 500]) {
      api.getMarketStatus.mockImplementation(async (id: string) => {
        if (id === 'w2') throw problem(code);
        return status(id, true);
      });
      const overview = await fetchMarketOverview(signal);
      // Writes still go to every active warehouse, the failed read included.
      expect(overview.warehouseIds).toEqual(['w1', 'w2', 'w3']);
      expect(overview.statuses.map((s) => s.warehouseId)).toEqual(['w1', 'w3']);
      expect(overview.schedules.map((s) => s.id)).toEqual(['s-w1', 's-w3']);
      expect(overview.failedWarehouses).toEqual([{ id: 'w2', name: 'Coonoor Sub' }]);
    }
  });

  it("BR-296: a failed schedules read marks that warehouse too (its status alone is not reported)", async () => {
    api.listMarketSchedules.mockImplementation(async (id: string) => {
      if (id === 'w3') throw problem(500);
      return { items: [schedule(`s-${id}`, id)] };
    });
    const overview = await fetchMarketOverview(signal);
    expect(overview.statuses.map((s) => s.warehouseId)).toEqual(['w1', 'w2']);
    expect(overview.failedWarehouses).toEqual([{ id: 'w3', name: 'Kotagiri Sub' }]);
  });

  it('BR-296: when no warehouse loads, the read fails with the first error (the card shows its retry)', async () => {
    const first = problem(500);
    api.getMarketStatus.mockImplementation(async (id: string) => {
      throw id === 'w1' ? first : problem(403);
    });
    await expect(fetchMarketOverview(signal)).rejects.toBe(first);
  });

  it('BR-296: no active warehouse is an empty overview, not an error', async () => {
    api.listAllWarehouses.mockResolvedValue([]);
    const overview = await fetchMarketOverview(signal);
    expect(overview).toEqual({ warehouseIds: [], statuses: [], schedules: [], failedWarehouses: [] });
  });
});
