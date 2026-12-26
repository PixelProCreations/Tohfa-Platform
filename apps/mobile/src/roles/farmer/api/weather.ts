import { api } from '../../../shell/api/client';

export type WeatherCondition =
  | 'CLEAR'
  | 'CLEAR_NIGHT'
  | 'PARTLY_CLOUDY'
  | 'CLOUDY'
  | 'FOG'
  | 'LIGHT_RAIN'
  | 'RAIN'
  | 'THUNDERSTORM';

export interface FarmWeatherLocation {
  farmName: string;
  village: string | null;
  latitude: number;
  longitude: number;
}

export interface FarmWeatherCurrent {
  temperatureC: number;
  feelsLikeC: number;
  condition: WeatherCondition;
  humidityPct: number;
  windKph: number;
  precipitationChancePct: number;
}

export interface FarmWeatherHourly {
  /** ISO 8601 UTC instant, 3-hour steps, next 24h. */
  at: string;
  temperatureC: number;
  condition: WeatherCondition;
}

export interface FarmWeatherDaily {
  /** 'YYYY-MM-DD' */
  date: string;
  minTempC: number;
  maxTempC: number;
  condition: WeatherCondition;
  precipitationMm: number;
}

export interface FarmWeatherAlert {
  id: string;
  type: 'FROST' | 'HEAVY_RAIN' | 'HEAT_WAVE' | 'HIGH_WINDS' | 'HIGH_HUMIDITY';
  severity: 'WARNING' | 'ADVISORY' | 'WATCH';
  title: string;
  subtitle: string;
  advisory: string;
  startsAt: string;
  expiresAt: string | null;
}

export interface FarmWeather {
  /**
   * docs/openapi.yaml only ever returns 'openweathermap'. The other two literals are kept so the existing
   * "estimated weather" notices (and their tests) still type-check; this module no longer produces them.
   */
  provider: 'mock' | 'openweathermap' | 'open-meteo-public';
  /** ISO 8601 UTC instant. */
  observedAt: string;
  location: FarmWeatherLocation;
  current: FarmWeatherCurrent;
  /** Up to 8 entries. */
  hourly: FarmWeatherHourly[];
  /** Up to 7 entries, first entry is today. */
  daily: FarmWeatherDaily[];
  alerts?: FarmWeatherAlert[];
}

/**
 * Fetch the current farm's weather snapshot (current conditions, next-24h hourly steps, 7-day outlook)
 * from GET /farmers/me/weather.
 *
 * There is deliberately no fallback. This used to substitute, on any failure, either the public
 * Open-Meteo forecast for a fixed point in Ooty or a fully synthetic forecast with an invented alert,
 * both labelled "Kolapatti Organic Farm" — so a farmer whose farm is elsewhere, or who was simply
 * offline, was shown someone else's (or nobody's) weather as their own. The backend answers 404 when
 * the farm has no recorded location and 502 when the provider is down; those errors are passed on so
 * the screen can say "weather not available" and offer Retry.
 */
export async function getFarmWeather(signal?: AbortSignal): Promise<FarmWeather> {
  const data = await api.get<FarmWeather>('/farmers/me/weather', signal);
  if (!data || !data.current) {
    throw new Error('Farm weather response had no current conditions');
  }
  return data;
}
