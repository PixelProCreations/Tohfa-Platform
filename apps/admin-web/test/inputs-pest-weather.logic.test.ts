/**
 * BR-310: the admin weather risk notes, pure decisions (inputs-weather.logic.ts): calendar date <-> API
 * date, the create body (empties left out), the PATCH diff (cleared optional fields are null), the from <= until
 * check, the retire / reactivate bodies, ordering, search and the permission gate.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { WeatherRiskNoteView } from '../src/app/features/inputs-pest/inputs-pest.types';
import { NO_VALUE } from '../src/app/features/inputs-pest/inputs-pest.strings';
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
} from '../src/app/features/inputs-pest/inputs-weather.logic';

const makeCan = (codes: readonly string[]) => (code: string): boolean => codes.includes(code);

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
    assert.equal(displayDateToIso('28-10-2026'), '2026-10-28');
    assert.equal(displayDateToIso(' 01-02-2027 '), '2027-02-01');
  });

  it('refuses empty, malformed and impossible dates', () => {
    assert.equal(displayDateToIso(''), null);
    assert.equal(displayDateToIso('2026-10-28'), null);
    assert.equal(displayDateToIso('28/10/2026'), null);
    assert.equal(displayDateToIso('31-02-2026'), null);
    assert.equal(displayDateToIso('29-02-2027'), null);
    assert.equal(displayDateToIso('29-02-2028'), '2028-02-29');
    assert.equal(displayDateToIso('00-01-2026'), null);
    assert.equal(displayDateToIso('10-13-2026'), null);
  });

  it('shows an API date as DD-MM-YYYY, and nothing for null', () => {
    assert.equal(isoToDisplayDate('2026-10-28'), '28-10-2026');
    assert.equal(isoToDisplayDate('2026-10-28T00:00:00Z'), '28-10-2026');
    assert.equal(isoToDisplayDate(null), '');
    assert.equal(isoToDisplayDate('garbage'), '');
  });

  it('the card validity uses the no-value dash for an open side', () => {
    assert.deepEqual(weatherNoteValidity(note()), { from: '01-12-2026', until: '20-12-2026' });
    assert.deepEqual(weatherNoteValidity(note({ validFrom: null, validUntil: null })), { from: NO_VALUE, until: NO_VALUE });
    assert.deepEqual(weatherNoteValidity(note({ validUntil: null })), { from: '01-12-2026', until: NO_VALUE });
  });
});

describe('BR-310: validation', () => {
  it('region and note are required', () => {
    assert.equal(validateWeatherNoteForm(form({ region: '  ' })), 'weatherNotes.form.error.regionRequired');
    assert.equal(validateWeatherNoteForm(form({ note: '' })), 'weatherNotes.form.error.noteRequired');
    assert.equal(validateWeatherNoteForm(form()), null);
  });

  it('keeps the server length limits', () => {
    assert.equal(validateWeatherNoteForm(form({ region: 'x'.repeat(121) })), 'weatherNotes.form.error.regionTooLong');
    assert.equal(validateWeatherNoteForm(form({ note: 'x'.repeat(2001) })), 'weatherNotes.form.error.noteTooLong');
    assert.equal(validateWeatherNoteForm(form({ riskLevel: 'x'.repeat(41) })), 'weatherNotes.form.error.riskLevelTooLong');
  });

  it('valid from must be on or before valid until; either may be empty', () => {
    assert.equal(validateWeatherNoteForm(form({ validFrom: '21-12-2026', validUntil: '20-12-2026' })), 'weatherNotes.form.error.dateOrder');
    assert.equal(validateWeatherNoteForm(form({ validFrom: '20-12-2026', validUntil: '20-12-2026' })), null);
    assert.equal(validateWeatherNoteForm(form({ validFrom: '01-12-2026', validUntil: '01-01-2027' })), null);
    assert.equal(validateWeatherNoteForm(form({ validFrom: '01-12-2026' })), null);
    assert.equal(validateWeatherNoteForm(form({ validUntil: '01-12-2026' })), null);
  });

  it('a typed date that is not a real dd-mm-yyyy date is refused', () => {
    assert.equal(validateWeatherNoteForm(form({ validFrom: '2026-12-01' })), 'weatherNotes.form.error.dateInvalid');
    assert.equal(validateWeatherNoteForm(form({ validUntil: '31-11-2026' })), 'weatherNotes.form.error.dateInvalid');
  });
});

describe('BR-310: create body', () => {
  it('sends only the filled fields, trimmed, dates as YYYY-MM-DD', () => {
    assert.deepEqual(buildWeatherNoteCreateBody(form({ region: ' Ooty ', note: ' Rain ' })), { region: 'Ooty', note: 'Rain' });
    assert.deepEqual(buildWeatherNoteCreateBody(form({ riskLevel: ' High ', validFrom: '01-12-2026', validUntil: '20-12-2026' })), { region: 'Ooty', note: 'Heavy rain expected', riskLevel: 'High', validFrom: '2026-12-01', validUntil: '2026-12-20' });
  });

  it('never sends an empty risk level or date', () => {
    const body = buildWeatherNoteCreateBody(form({ riskLevel: '   ' }));
    assert.deepEqual(Object.keys(body).sort(), ['note', 'region']);
  });
});

describe('BR-310: PATCH diff', () => {
  it('an untouched form sends nothing', () => {
    assert.deepEqual(buildWeatherNotePatchBody(note(), weatherNoteFormFrom(note())), {});
  });

  it('sends only the changed fields', () => {
    const values = { ...weatherNoteFormFrom(note()), region: 'Coonoor', validUntil: '25-12-2026' };
    assert.deepEqual(buildWeatherNotePatchBody(note(), values), { region: 'Coonoor', validUntil: '2026-12-25' });
  });

  it('cleared optional fields are sent as null', () => {
    const values = { ...weatherNoteFormFrom(note()), riskLevel: '', validFrom: '', validUntil: ' ' };
    assert.deepEqual(buildWeatherNotePatchBody(note(), values), { riskLevel: null, validFrom: null, validUntil: null });
  });

  it('setting a value on a field that was null sends it', () => {
    const empty = note({ riskLevel: null, validFrom: null, validUntil: null });
    const values = { ...weatherNoteFormFrom(empty), riskLevel: 'Moderate', validFrom: '05-12-2026' };
    assert.deepEqual(buildWeatherNotePatchBody(empty, values), { riskLevel: 'Moderate', validFrom: '2026-12-05' });
  });

  it('a stored date with a time part is not mistaken for a change', () => {
    const stamped = note({ validFrom: '2026-12-01T00:00:00.000Z' });
    assert.deepEqual(buildWeatherNotePatchBody(stamped, weatherNoteFormFrom(stamped)), {});
  });
});

describe('BR-310: retire / reactivate, order, search, permission', () => {
  it('retire sends isActive false, reactivate isActive true, nothing else', () => {
    assert.deepEqual(weatherNoteStatusBody(note({ isActive: true })), { isActive: false });
    assert.deepEqual(weatherNoteStatusBody(note({ isActive: false })), { isActive: true });
  });

  it('active notes come first, the server order kept inside each group', () => {
    const items = [note({ id: 'a', isActive: false }), note({ id: 'b' }), note({ id: 'c', isActive: false }), note({ id: 'd' })];
    assert.deepEqual(sortWeatherNotes(items).map((n) => n.id), ['b', 'd', 'a', 'c']);
  });

  it('search matches region, note or risk level, case-insensitive', () => {
    const items = [note({ id: 'a', region: 'Ooty' }), note({ id: 'b', region: 'Kotagiri', note: 'Frost', riskLevel: null })];
    assert.deepEqual(filterWeatherNotes(items, ' ooty ').map((n) => n.id), ['a']);
    assert.deepEqual(filterWeatherNotes(items, 'FROST').map((n) => n.id), ['b']);
    assert.deepEqual(filterWeatherNotes(items, 'high').map((n) => n.id), ['a']);
    assert.deepEqual(filterWeatherNotes(items, '').map((n) => n.id), ['a', 'b']);
  });

  it('only pest.library.manage manages notes', () => {
    assert.equal(WEATHER_NOTES_PERMISSION, 'pest.library.manage');
    assert.equal(canManageWeatherNotes(makeCan(['pest.library.manage'])), true);
    assert.equal(canManageWeatherNotes(makeCan(['pest.library.view'])), false);
  });
});
