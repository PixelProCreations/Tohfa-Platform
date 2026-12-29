/**
 * Item 6 (made-up weather): getFarmWeather used to swallow any failure of GET /farmers/me/weather and
 * return weather for a hard-coded "Kolapatti Organic Farm" in Ooty — first from the public Open-Meteo
 * API at fixed coordinates, then, if that also failed, from a fully synthetic forecast with an invented
 * "Elevated Fungal Risk" alert. A farmer anywhere else saw someone else's (or nobody's) weather as theirs.
 *
 * The farm-weather contract (docs/openapi.yaml getMyFarmWeather) is: real per-farm data from the
 * backend, or an error (404 no farm centroid, 502 provider down). These tests pin that the app passes
 * the error on instead of inventing data, and never calls a third-party weather service itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('../../../shell/api/client', () => ({
  api: { get: client.get },
}));

import { getFarmWeather, type FarmWeather } from '../api/weather';

const REAL: FarmWeather = {
  provider: 'openweathermap',
  observedAt: '2026-12-23T06:00:00.000Z',
  location: { farmName: 'Green Valley', village: 'Kotagiri', latitude: 11.42, longitude: 76.86 },
  current: {
    temperatureC: 17,
    feelsLikeC: 16,
    condition: 'CLOUDY',
    humidityPct: 70,
    windKph: 6,
    precipitationChancePct: 20,
  },
  hourly: [],
  daily: [],
};

const fetchSpy = vi.fn();

beforeEach(() => {
  client.get.mockReset();
  fetchSpy.mockReset();
  fetchSpy.mockRejectedValue(new Error('no third-party fetch expected'));
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('farm weather is the farm’s real weather or nothing', () => {
  it('returns the backend snapshot unchanged when GET /farmers/me/weather succeeds', async () => {
    client.get.mockResolvedValue(REAL);
    await expect(getFarmWeather()).resolves.toEqual(REAL);
    expect(client.get).toHaveBeenCalledWith('/farmers/me/weather', undefined);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('when the backend call fails, the error reaches the caller — no made-up farm, no public weather call', async () => {
    const err = new Error('502 provider down');
    client.get.mockRejectedValue(err);
    await expect(getFarmWeather()).rejects.toBe(err);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('when even the public service would have worked, nothing is substituted for the farm’s weather', async () => {
    client.get.mockRejectedValue(new Error('offline'));
    fetchSpy.mockResolvedValue({ ok: true, json: async () => ({ current: { temperature_2m: 19 } }) });
    let result: unknown = null;
    try {
      result = await getFarmWeather();
    } catch {
      // expected
    }
    expect(result).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('a reply without current conditions is treated as no weather, not filled in', async () => {
    client.get.mockResolvedValue({ ...REAL, current: undefined });
    await expect(getFarmWeather()).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('the abort signal is passed through to the backend call', async () => {
    client.get.mockResolvedValue(REAL);
    const controller = new AbortController();
    await getFarmWeather(controller.signal);
    expect(client.get).toHaveBeenCalledWith('/farmers/me/weather', controller.signal);
  });
});
