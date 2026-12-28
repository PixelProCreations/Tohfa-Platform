/**
 * BR-310: the decisions behind the weather risk notes list and form, ported from the Super Admin mobile
 * weatherNotesLogic.ts (origin/Dev). No Angular: test/inputs-pest-weather.logic.test.ts runs it in plain Node.
 *
 * A note is a static advisory an admin writes (no computed risk, BR-38). Farmers see it while it is active and inside
 * its window. There is no delete: retiring is PATCH {isActive: false}. The date boxes take dd-mm-yyyy, as on mobile,
 * and the API YYYY-MM-DD. Length limits mirror pest.admin-catalog.schema.ts: field formats, not business thresholds.
 */
import type {
  CreateWeatherRiskNoteDto,
  UpdateWeatherRiskNoteDto,
  WeatherRiskNoteView,
} from './inputs-pest.types';
import { NO_VALUE, ipt, type InputsPestStringKey } from './inputs-pest.strings';
import type { Can } from './inputs-pest-views.logic';

/** Every admin weather-note route needs this code (docs/rbac.json; BR-310). */
export const WEATHER_NOTES_PERMISSION = 'pest.library.manage';

export const WEATHER_REGION_MAX = 120;
export const WEATHER_NOTE_MAX = 2000;
export const WEATHER_RISK_LEVEL_MAX = 40;

export function canManageWeatherNotes(can: Can): boolean {
  return can(WEATHER_NOTES_PERMISSION);
}

function isRealDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  // Day 0 of the next month is the last day of this one; UTC so no time zone shifts it.
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** '28-10-2026' (the calendar modal's default format) -> '2026-10-28'. Null for empty or not a real date. */
export function displayDateToIso(display: string): string | null {
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(display.trim());
  if (m === null) return null;
  const [, dd, mm, yyyy] = m as unknown as [string, string, string, string];
  if (!isRealDate(Number(yyyy), Number(mm), Number(dd))) return null;
  return `${yyyy}-${mm}-${dd}`;
}

/** '2026-10-28' (API) -> '28-10-2026' (form and card). Empty for null or anything that is not YYYY-MM-DD. */
export function isoToDisplayDate(iso: string | null | undefined): string {
  if (typeof iso !== 'string') return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (m === null) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** The card's validity line: "from - until", each side the no-value dash when it is open. */
export function weatherNoteValidity(note: Pick<WeatherRiskNoteView, 'validFrom' | 'validUntil'>): { from: string; until: string } {
  return {
    from: isoToDisplayDate(note.validFrom) || NO_VALUE,
    until: isoToDisplayDate(note.validUntil) || NO_VALUE,
  };
}

/** Active notes first; within each group the server's order (newest first) is kept. */
export function sortWeatherNotes(items: readonly WeatherRiskNoteView[]): WeatherRiskNoteView[] {
  return [...items.filter((n) => n.isActive), ...items.filter((n) => !n.isActive)];
}

/** Notes whose region, note or risk level contains the query (case-insensitive, trimmed). */
export function filterWeatherNotes(items: readonly WeatherRiskNoteView[], query: string): WeatherRiskNoteView[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...items];
  return items.filter((n) => [n.region, n.note, n.riskLevel ?? ''].some((v) => v.toLowerCase().includes(q)));
}

/** Retire an active note, reactivate a retired one: the whole PATCH body. */
export function weatherNoteStatusBody(note: Pick<WeatherRiskNoteView, 'isActive'>): UpdateWeatherRiskNoteDto {
  return { isActive: !note.isActive };
}

/** The form as typed: strings so the inputs stay controlled; dates in the calendar's DD-MM-YYYY. */
export interface WeatherNoteFormValues {
  region: string;
  note: string;
  riskLevel: string;
  validFrom: string;
  validUntil: string;
}

export function weatherNoteFormFrom(note: WeatherRiskNoteView | null | undefined): WeatherNoteFormValues {
  if (!note) return { region: '', note: '', riskLevel: '', validFrom: '', validUntil: '' };
  return {
    region: note.region,
    note: note.note,
    riskLevel: note.riskLevel ?? '',
    validFrom: isoToDisplayDate(note.validFrom),
    validUntil: isoToDisplayDate(note.validUntil),
  };
}

/** The first problem with the form, as an i18n key, or null when it can be sent. */
export function validateWeatherNoteForm(values: WeatherNoteFormValues): InputsPestStringKey | null {
  const region = values.region.trim();
  const note = values.note.trim();
  if (region === '') return 'weatherNotes.form.error.regionRequired';
  if (region.length > WEATHER_REGION_MAX) return 'weatherNotes.form.error.regionTooLong';
  if (note === '') return 'weatherNotes.form.error.noteRequired';
  if (note.length > WEATHER_NOTE_MAX) return 'weatherNotes.form.error.noteTooLong';
  if (values.riskLevel.trim().length > WEATHER_RISK_LEVEL_MAX) return 'weatherNotes.form.error.riskLevelTooLong';
  const from = values.validFrom.trim();
  const until = values.validUntil.trim();
  const fromIso = from === '' ? null : displayDateToIso(from);
  const untilIso = until === '' ? null : displayDateToIso(until);
  if ((from !== '' && fromIso === null) || (until !== '' && untilIso === null)) return 'weatherNotes.form.error.dateInvalid';
  // ISO dates compare correctly as strings. The server checks the same order (after a PATCH is applied).
  if (fromIso !== null && untilIso !== null && fromIso > untilIso) return 'weatherNotes.form.error.dateOrder';
  return null;
}

/** POST body: trimmed; optional fields only when filled (the strict server schema rejects empty strings). */
export function buildWeatherNoteCreateBody(values: WeatherNoteFormValues): CreateWeatherRiskNoteDto {
  const body: CreateWeatherRiskNoteDto = { region: values.region.trim(), note: values.note.trim() };
  const riskLevel = values.riskLevel.trim();
  if (riskLevel !== '') body.riskLevel = riskLevel;
  const from = displayDateToIso(values.validFrom);
  if (from !== null) body.validFrom = from;
  const until = displayDateToIso(values.validUntil);
  if (until !== null) body.validUntil = until;
  return body;
}

/** A stored date as YYYY-MM-DD (null when open), whatever time part the server may add. */
function storedDate(iso: string | null): string | null {
  const display = isoToDisplayDate(iso);
  return display === '' ? null : displayDateToIso(display);
}

/**
 * PATCH body with only what changed. A cleared optional field (risk level, either date) is sent as null, which
 * clears it on the server. Empty when nothing changed (the form then sends nothing).
 */
export function buildWeatherNotePatchBody(original: WeatherRiskNoteView, values: WeatherNoteFormValues): UpdateWeatherRiskNoteDto {
  const body: UpdateWeatherRiskNoteDto = {};
  const region = values.region.trim();
  if (region !== original.region) body.region = region;
  const note = values.note.trim();
  if (note !== original.note) body.note = note;
  const riskLevel = values.riskLevel.trim();
  if (riskLevel !== (original.riskLevel ?? '')) body.riskLevel = riskLevel === '' ? null : riskLevel;
  const from = values.validFrom.trim() === '' ? null : displayDateToIso(values.validFrom);
  if (from !== storedDate(original.validFrom)) body.validFrom = from;
  const until = values.validUntil.trim() === '' ? null : displayDateToIso(values.validUntil);
  if (until !== storedDate(original.validUntil)) body.validUntil = until;
  return body;
}

/** The {{max}} each length message names. */
const ERROR_MAX: Partial<Record<InputsPestStringKey, number>> = {
  'weatherNotes.form.error.regionTooLong': WEATHER_REGION_MAX,
  'weatherNotes.form.error.noteTooLong': WEATHER_NOTE_MAX,
  'weatherNotes.form.error.riskLevelTooLong': WEATHER_RISK_LEVEL_MAX,
};

export function weatherNoteErrorText(key: InputsPestStringKey): string {
  const max = ERROR_MAX[key];
  return ipt(key, max === undefined ? {} : { max });
}
