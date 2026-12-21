/**
 * BR-310: the admin weather risk notes, pure decisions (screens/inputs/weatherNotesLogic.ts): calendar date <-> API
 * date, the create body (empties left out), the PATCH diff (cleared optional fields are null), the from <= until
 * check, the retire / reactivate bodies, ordering, search and the permission gate.
 */
import { describe, expect, it } from 'vitest';
import type { WeatherRiskNoteView } from '../api/pestLibrary';
import { makeCan } from '../permissions/can';
import { ADMIN_NO_VALUE } from '../utils/noValue';
import {
  WEATHER_NOTES_PERMISSION,
  buildWeatherNoteCreateBody,
  buildWeatherNotePatchBody,
  canManageWeatherNotes,
  displayDateToIso,
  filterWeatherNotes,
  isoToDisplayDate,
  sortWeatherNotes,
  validateWeatherNoteForm,
  weatherNoteFormFrom,
  weatherNoteStatusBody,
  weatherNoteValidity,
  type WeatherNoteFormValues,
} from '../screens/inputs/weatherNotesLogic';

function note(over: Partial<WeatherRiskNoteView> = {}): WeatherRiskNoteView {
  return {
    id: 'n1',
    region: 'Ooty',
    note: 'Heavy rain expected',
    riskLevel: 'High',
    validFrom: '2026-12-01',
    validUntil: '2026-12-20',
    isActive: true,
    createdBy: 'u1',
    updatedBy: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...over,
  };
}

const form = (over: Partial<WeatherNoteFormValues> = {}): WeatherNoteFormValues => ({
  region: 'Ooty',
  note: 'Heavy rain expected',
  riskLevel: '',
  validFrom: '',
  validUntil: '',
  ...over,
});

describe('BR-310: calendar date <-> API date', () => {
  it('converts the calendar modal format DD-MM-YYYY to YYYY-MM-DD', () => {
    expect(displayDateToIso('28-10-2026')).toBe('2026-10-28');
    expect(displayDateToIso(' 01-02-2027 ')).toBe('2027-02-01');
  });

  it('refuses empty, malformed and impossible dates', () => {
    expect(displayDateToIso('')).toBeNull();
    expect(displayDateToIso('2026-10-28')).toBeNull();
    expect(displayDateToIso('28/10/2026')).toBeNull();
    expect(displayDateToIso('31-02-2026')).toBeNull();
    expect(displayDateToIso('29-02-2027')).toBeNull();
    expect(displayDateToIso('29-02-2028')).toBe('2028-02-29');
    expect(displayDateToIso('00-01-2026')).toBeNull();
    expect(displayDateToIso('10-13-2026')).toBeNull();
  });

  it('shows an API date as DD-MM-YYYY, and nothing for null', () => {
    expect(isoToDisplayDate('2026-10-28')).toBe('28-10-2026');
    expect(isoToDisplayDate('2026-10-28T00:00:00Z')).toBe('28-10-2026');
    expect(isoToDisplayDate(null)).toBe('');
    expect(isoToDisplayDate('garbage')).toBe('');
  });

  it('the card validity uses the no-value dash for an open side', () => {
    expect(weatherNoteValidity(note())).toEqual({ from: '01-12-2026', until: '20-12-2026' });
    expect(weatherNoteValidity(note({ validFrom: null, validUntil: null }))).toEqual({ from: ADMIN_NO_VALUE, until: ADMIN_NO_VALUE });
    expect(weatherNoteValidity(note({ validUntil: null }))).toEqual({ from: '01-12-2026', until: ADMIN_NO_VALUE });
  });
});

describe('BR-310: validation', () => {
  it('region and note are required', () => {
    expect(validateWeatherNoteForm(form({ region: '  ' }))).toBe('weatherNotes.form.error.regionRequired');
    expect(validateWeatherNoteForm(form({ note: '' }))).toBe('weatherNotes.form.error.noteRequired');
    expect(validateWeatherNoteForm(form())).toBeNull();
  });

  it('keeps the server length limits', () => {
    expect(validateWeatherNoteForm(form({ region: 'x'.repeat(121) }))).toBe('weatherNotes.form.error.regionTooLong');
    expect(validateWeatherNoteForm(form({ note: 'x'.repeat(2001) }))).toBe('weatherNotes.form.error.noteTooLong');
    expect(validateWeatherNoteForm(form({ riskLevel: 'x'.repeat(41) }))).toBe('weatherNotes.form.error.riskLevelTooLong');
  });

  it('valid from must be on or before valid until; either may be empty', () => {
    expect(validateWeatherNoteForm(form({ validFrom: '21-12-2026', validUntil: '20-12-2026' }))).toBe('weatherNotes.form.error.dateOrder');
    expect(validateWeatherNoteForm(form({ validFrom: '20-12-2026', validUntil: '20-12-2026' }))).toBeNull();
    expect(validateWeatherNoteForm(form({ validFrom: '01-12-2026', validUntil: '01-01-2027' }))).toBeNull();
    expect(validateWeatherNoteForm(form({ validFrom: '01-12-2026' }))).toBeNull();
    expect(validateWeatherNoteForm(form({ validUntil: '01-12-2026' }))).toBeNull();
  });

  it('a typed date that is not a real dd-mm-yyyy date is refused', () => {
    expect(validateWeatherNoteForm(form({ validFrom: '2026-12-01' }))).toBe('weatherNotes.form.error.dateInvalid');
    expect(validateWeatherNoteForm(form({ validUntil: '31-11-2026' }))).toBe('weatherNotes.form.error.dateInvalid');
  });
});

describe('BR-310: create body', () => {
  it('sends only the filled fields, trimmed, dates as YYYY-MM-DD', () => {
    expect(buildWeatherNoteCreateBody(form({ region: ' Ooty ', note: ' Rain ' }))).toEqual({ region: 'Ooty', note: 'Rain' });
    expect(
      buildWeatherNoteCreateBody(form({ riskLevel: ' High ', validFrom: '01-12-2026', validUntil: '20-12-2026' })),
    ).toEqual({ region: 'Ooty', note: 'Heavy rain expected', riskLevel: 'High', validFrom: '2026-12-01', validUntil: '2026-12-20' });
  });

  it('never sends an empty risk level or date', () => {
    const body = buildWeatherNoteCreateBody(form({ riskLevel: '   ' }));
    expect(Object.keys(body).sort()).toEqual(['note', 'region']);
  });
});

describe('BR-310: PATCH diff', () => {
  it('an untouched form sends nothing', () => {
    expect(buildWeatherNotePatchBody(note(), weatherNoteFormFrom(note()))).toEqual({});
  });

  it('sends only the changed fields', () => {
    const values = { ...weatherNoteFormFrom(note()), region: 'Coonoor', validUntil: '25-12-2026' };
    expect(buildWeatherNotePatchBody(note(), values)).toEqual({ region: 'Coonoor', validUntil: '2026-12-25' });
  });

  it('cleared optional fields are sent as null', () => {
    const values = { ...weatherNoteFormFrom(note()), riskLevel: '', validFrom: '', validUntil: ' ' };
    expect(buildWeatherNotePatchBody(note(), values)).toEqual({ riskLevel: null, validFrom: null, validUntil: null });
  });

  it('setting a value on a field that was null sends it', () => {
    const empty = note({ riskLevel: null, validFrom: null, validUntil: null });
    const values = { ...weatherNoteFormFrom(empty), riskLevel: 'Moderate', validFrom: '05-12-2026' };
    expect(buildWeatherNotePatchBody(empty, values)).toEqual({ riskLevel: 'Moderate', validFrom: '2026-12-05' });
  });

  it('a stored date with a time part is not mistaken for a change', () => {
    const stamped = note({ validFrom: '2026-12-01T00:00:00.000Z' });
    expect(buildWeatherNotePatchBody(stamped, weatherNoteFormFrom(stamped))).toEqual({});
  });
});

describe('BR-310: retire / reactivate, order, search, permission', () => {
  it('retire sends isActive false, reactivate isActive true, nothing else', () => {
    expect(weatherNoteStatusBody(note({ isActive: true }))).toEqual({ isActive: false });
    expect(weatherNoteStatusBody(note({ isActive: false }))).toEqual({ isActive: true });
  });

  it('active notes come first, the server order kept inside each group', () => {
    const items = [note({ id: 'a', isActive: false }), note({ id: 'b' }), note({ id: 'c', isActive: false }), note({ id: 'd' })];
    expect(sortWeatherNotes(items).map((n) => n.id)).toEqual(['b', 'd', 'a', 'c']);
  });

  it('search matches region, note or risk level, case-insensitive', () => {
    const items = [note({ id: 'a', region: 'Ooty' }), note({ id: 'b', region: 'Kotagiri', note: 'Frost', riskLevel: null })];
    expect(filterWeatherNotes(items, ' ooty ').map((n) => n.id)).toEqual(['a']);
    expect(filterWeatherNotes(items, 'FROST').map((n) => n.id)).toEqual(['b']);
    expect(filterWeatherNotes(items, 'high').map((n) => n.id)).toEqual(['a']);
    expect(filterWeatherNotes(items, '').map((n) => n.id)).toEqual(['a', 'b']);
  });

  it('only pest.library.manage manages notes; no can means no permission', () => {
    expect(WEATHER_NOTES_PERMISSION).toBe('pest.library.manage');
    expect(canManageWeatherNotes(makeCan(['pest.library.manage']))).toBe(true);
    expect(canManageWeatherNotes(makeCan(['pest.library.view']))).toBe(false);
    expect(canManageWeatherNotes(undefined)).toBe(false);
  });
});
