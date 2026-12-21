/**
 * Live data for the admin weather risk notes (BR-310; screens/inputs/WeatherRiskNotesScreen.tsx). Thin wrappers over
 * ./hooks.ts; the requests live in ./pestLibrary.ts, the decisions in screens/inputs/weatherNotesLogic.ts (tested),
 * since hooks cannot be rendered in this app's plain-Node vitest.
 *
 * Every admin weather route needs pest.library.manage, so the list hook takes `{ enabled }` and the screen skips the
 * request when its `can()` denies it. The server still decides (root CLAUDE.md 2.1).
 */
import {
  createWeatherRiskNote,
  listWeatherRiskNotes,
  updateWeatherRiskNote,
  type CreateWeatherRiskNoteDto,
  type UpdateWeatherRiskNoteDto,
} from './pestLibrary';
import { useAdminMutation, useAdminQuery } from './hooks';
import { adminKeys } from './queryKeys';

export const WEATHER_NOTES_MODULE = 'weatherRiskNotes';

export const weatherNoteKeys = {
  list: () => adminKeys.scoped(WEATHER_NOTES_MODULE, undefined, { resource: 'list' }),
};

const WEATHER_INVALIDATES = [adminKeys.module(WEATHER_NOTES_MODULE)] as const;

export interface WeatherNotesHookOptions {
  enabled?: boolean | undefined;
}

/** Every note, retired and expired included (GET /admin/weather-risk-notes). */
export function useWeatherRiskNotes(options: WeatherNotesHookOptions = {}) {
  return useAdminQuery(weatherNoteKeys.list(), (signal) => listWeatherRiskNotes(signal), options);
}

/** POST /admin/weather-risk-notes. */
export function useCreateWeatherRiskNote() {
  return useAdminMutation({
    mutationFn: (body: CreateWeatherRiskNoteDto) => createWeatherRiskNote(body),
    invalidates: WEATHER_INVALIDATES,
  });
}

/** PATCH /admin/weather-risk-notes/{id}: any field, plus isActive (false retires, true reactivates). */
export function useUpdateWeatherRiskNote() {
  return useAdminMutation({
    mutationFn: (vars: { id: string; body: UpdateWeatherRiskNoteDto }) => updateWeatherRiskNote(vars.id, vars.body),
    invalidates: WEATHER_INVALIDATES,
  });
}
