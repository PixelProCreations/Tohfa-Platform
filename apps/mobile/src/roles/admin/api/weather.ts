/**
 * Regional weather for Admin dashboards — fetched through the backend.
 *
 * The mobile device cannot reach external APIs (api.open-meteo.com etc.)
 * but CAN reach the local backend. The backend proxies the request to
 * OpenWeatherMap server-side via GET /v1/admin/weather?latitude=X&longitude=Y.
 * When the backend is unreachable the hook returns null and the card shows
 * dashes — no fake data.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatAdminTime, istHour } from '../utils/datetime';
import { api } from '../../../shell/api/client';

export type AdminWeatherCondition =
  | 'CLEAR'
  | 'CLEAR_NIGHT'
  | 'PARTLY_CLOUDY'
  | 'CLOUDY'
  | 'FOG'
  | 'LIGHT_RAIN'
  | 'RAIN'
  | 'THUNDERSTORM';

export type AdminWeatherAlertKind = 'FROST' | 'HEAVY_RAIN' | 'HIGH_HUMIDITY';

export interface AdminWeatherHourlySlot {
  at: string;
  timeLabel: string;
  temperatureC: number;
  condition: AdminWeatherCondition;
}

export interface AdminWeatherSnapshot {
  provider: 'open-meteo-public';
  observedAt: string;
  temperatureC: number;
  feelsLikeC: number;
  minTempC: number;
  maxTempC: number;
  humidityPct: number;
  windKph: number;
  precipitationMm: number;
  condition: AdminWeatherCondition;
  alert: AdminWeatherAlertKind | null;
  hourly: AdminWeatherHourlySlot[];
}

export const ADMIN_DEFAULT_HUB_COORDS = {
  latitude: 11.4102,
  longitude: 76.695,
} as const;

const CACHE_TTL_MS = 15 * 60 * 1000;
const HOURLY_SLOTS_COUNT = 4;

interface CacheEntry {
  key: string;
  fetchedAt: number;
  data: AdminWeatherSnapshot;
}

const weatherCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<AdminWeatherSnapshot | null>>();

function deriveAlertKind(input: {
  minTempC: number;
  dailyPrecipMm: number;
  condition: AdminWeatherCondition;
  humidityPct: number;
}): AdminWeatherAlertKind | null {
  if (input.minTempC <= 4) return 'FROST';
  if (input.dailyPrecipMm >= 20 || input.condition === 'THUNDERSTORM') return 'HEAVY_RAIN';
  if (input.humidityPct >= 80) return 'HIGH_HUMIDITY';
  return null;
}

/** Resets cached admin weather (used by unit tests). */
export function clearAdminWeatherCache(): void {
  weatherCache.clear();
  inflightRequests.clear();
}

/* ── Backend response mapping ────────────────────────────────────────── */

interface BackendAdminWeather {
  provider: string;
  observedAt: string;
  current: {
    temperatureC: number;
    feelsLikeC: number;
    condition: string;
    humidityPct: number;
    windKph: number;
    precipitationChancePct: number;
  };
  hourly: Array<{ at: string; temperatureC: number; condition: string }>;
  daily: Array<{ date: string; minTempC: number; maxTempC: number; condition: string; precipitationMm: number }>;
}

function mapBackendCondition(condition: string, isNight: boolean): AdminWeatherCondition {
  const valid: AdminWeatherCondition[] = ['CLEAR', 'CLEAR_NIGHT', 'PARTLY_CLOUDY', 'CLOUDY', 'FOG', 'LIGHT_RAIN', 'RAIN', 'THUNDERSTORM'];
  if (valid.includes(condition as AdminWeatherCondition)) return condition as AdminWeatherCondition;
  return isNight ? 'CLEAR_NIGHT' : 'PARTLY_CLOUDY';
}

function mapBackendResponse(data: BackendAdminWeather): AdminWeatherSnapshot | null {
  if (!data?.current || typeof data.current.temperatureC !== 'number') return null;

  const now = new Date();
  const hour = istHour(now);
  const isNight = hour < 6 || hour >= 19;

  const condition = mapBackendCondition(data.current.condition, isNight);
  const minTempC = data.daily?.[0]?.minTempC ?? Math.round(data.current.temperatureC);
  const maxTempC = data.daily?.[0]?.maxTempC ?? Math.round(data.current.temperatureC);
  const dailyPrecipMm = data.daily?.[0]?.precipitationMm ?? 0;

  const hourly: AdminWeatherHourlySlot[] = (data.hourly ?? []).slice(0, HOURLY_SLOTS_COUNT).map((h) => {
    const slotHour = istHour(new Date(h.at));
    const slotNight = slotHour < 6 || slotHour >= 19;
    return {
      at: h.at,
      timeLabel: formatAdminTime(h.at),
      temperatureC: Math.round(h.temperatureC),
      condition: mapBackendCondition(h.condition, slotNight),
    };
  });

  return {
    provider: 'open-meteo-public',
    observedAt: data.observedAt,
    temperatureC: Math.round(data.current.temperatureC),
    feelsLikeC: Math.round(data.current.feelsLikeC),
    minTempC: Math.round(minTempC),
    maxTempC: Math.round(maxTempC),
    humidityPct: Math.round(data.current.humidityPct),
    windKph: Math.round(data.current.windKph),
    precipitationMm: Math.round(dailyPrecipMm * 10) / 10,
    condition,
    alert: deriveAlertKind({ minTempC, dailyPrecipMm, condition, humidityPct: data.current.humidityPct }),
    hourly,
  };
}

/* ── Public API ──────────────────────────────────────────────────────── */

export async function getAdminRegionalWeather(
  opts: {
    latitude?: number | undefined;
    longitude?: number | undefined;
    forceRefresh?: boolean | undefined;
    signal?: AbortSignal | undefined;
  } = {},
): Promise<AdminWeatherSnapshot | null> {
  if (opts.signal?.aborted) return null;

  const latitude = opts.latitude ?? ADMIN_DEFAULT_HUB_COORDS.latitude;
  const longitude = opts.longitude ?? ADMIN_DEFAULT_HUB_COORDS.longitude;
  const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  const nowMs = Date.now();

  const cached = weatherCache.get(key);
  if (!opts.forceRefresh && cached !== undefined && nowMs - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  if (!opts.forceRefresh) {
    const existing = inflightRequests.get(key);
    if (existing) {
      const result = await existing;
      return opts.signal?.aborted ? null : result;
    }
  }

  let runRef: Promise<AdminWeatherSnapshot | null> | null = null;
  const run: Promise<AdminWeatherSnapshot | null> = (async (): Promise<AdminWeatherSnapshot | null> => {
    try {
      const data = await api.get<BackendAdminWeather>(
        `/admin/weather?latitude=${latitude}&longitude=${longitude}`,
      );
      const snapshot = mapBackendResponse(data);
      if (snapshot) {
        weatherCache.set(key, { key, fetchedAt: Date.now(), data: snapshot });
        if (__DEV__) console.warn('[AdminWeather] success:', snapshot.temperatureC, '°C', snapshot.condition);
      }
      return snapshot;
    } catch (err) {
      if (__DEV__) console.warn('[AdminWeather] fetch failed:', err);
      return null;
    } finally {
      if (runRef !== null && inflightRequests.get(key) === runRef) {
        inflightRequests.delete(key);
      }
    }
  })();

  runRef = run;
  inflightRequests.set(key, run);
  return run.then((result) => (opts.signal?.aborted ? null : result));
}

export interface UseAdminWeatherResult {
  weather: AdminWeatherSnapshot | null;
  isLoading: boolean;
  error: boolean;
  refresh: () => void;
}

export function useAdminWeather(opts: { latitude?: number | undefined; longitude?: number | undefined; enabled?: boolean } = {}): UseAdminWeatherResult {
  const enabled = opts.enabled ?? true;
  const [weather, setWeather] = useState<AdminWeatherSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);
  const mountedRef = useRef(true);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const load = useCallback(
    async (forceRefresh = false) => {
      if (!enabled) {
        setIsLoading(false);
        return;
      }
      const reqId = ++requestIdRef.current;
      setIsLoading(true);
      setError(false);
      const next = await getAdminRegionalWeather({
        latitude: opts.latitude,
        longitude: opts.longitude,
        forceRefresh,
      });
      if (!mountedRef.current || requestIdRef.current !== reqId) return;
      if (next !== null) {
        setWeather(next);
        setError(false);
      } else {
        setError(true);
      }
      setIsLoading(false);
    },
    [enabled, opts.latitude, opts.longitude],
  );

  useEffect(() => {
    if (!enabled) return;
    void load(false);
    return () => {
      requestIdRef.current += 1;
    };
  }, [enabled, load]);

  const refresh = useCallback(() => {
    void load(true);
  }, [load]);

  return { weather, isLoading, error, refresh };
}
