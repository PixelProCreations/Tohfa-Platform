/**
 * BR-301: New Crop suggests the expected harvest date from the chosen crop's own
 * days to harvest (crop master `durationDays`), never from one fixed default.
 *
 *  - a single value ("70 days") -> planting date + 70 days;
 *  - a range ("90 - 120 days") -> planting date + the minimum (BR-290 D4);
 *  - missing / unparsable -> no suggestion, the field stays empty (never + 75);
 *  - a perennial (tree) crop -> no suggestion, the field stays empty with a hint;
 *  - a date the farmer picked by hand is never overwritten by a later change of
 *    the planting date or the crop;
 *  - an empty expected harvest date is simply not sent (it is optional in
 *    createFarmCropBody / FarmCropCreateRequest).
 *
 * Plain Node + react-test-renderer, native modules mocked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';

vi.mock('react-native', () => ({
  Modal: 'Modal',
  Platform: { OS: 'android', select: (obj: Record<string, unknown>) => obj['android'] ?? obj['default'] },
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: Record<string, unknown>) => s, flatten: (s: unknown) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  TouchableOpacity: 'TouchableOpacity',
  View: 'View',
  useWindowDimensions: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }),
}));

vi.mock('react-native-svg', () => ({
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
  Line: 'Line',
  Path: 'Path',
  Rect: 'Rect',
}));

import { setLocale } from '../../../i18n/farmer';
import type { CropMasterResponse } from '../api/crops';
import type { DiaryPlot } from '../api/farmDiary';
import * as constants from '../screens/farm/crops/newCrop/constants';
import { formatDisplayDate, optionalIsoDate } from '../screens/farm/crops/newCrop/constants';
import { suggestHarvestDate } from '../screens/farm/crops/newCrop/harvestSuggestion';
import { DatesGradeStep } from '../screens/farm/crops/newCrop/DatesGradeStep';
import { nt } from '../screens/farm/crops/newCrop/i18n';
import {
  initialNewCropState,
  newCropReducer,
  type NewCropFormApi,
  type NewCropFormState,
} from '../screens/farm/crops/newCrop/useNewCropForm';

afterEach(() => setLocale('en'));

function crop(id: string, name: string, extra: Partial<CropMasterResponse> = {}): CropMasterResponse {
  return {
    id,
    slug: id,
    name,
    nameTa: null,
    categoryId: 'cat-veg',
    botanicalName: null,
    defaultUnit: 'kg',
    seasonMonths: null,
    shelfLifeDays: null,
    iconKey: null,
    isActive: true,
    ...extra,
  };
}

const BEANS = crop('cm-beans', 'Beans', { durationDays: '70 days', isPerennial: false });
const CARROT = crop('cm-carrot', 'Carrot', { durationDays: '90 - 120 days', isPerennial: false });
const NO_DURATION = crop('cm-none', 'Mystery', { durationDays: null, isPerennial: false });
const MONTHS_TEXT = crop('cm-months', 'Months text', { durationDays: '3 months', isPerennial: false });
const AVOCADO = crop('cm-avocado', 'Avocado', { durationDays: '365 days', isPerennial: true });
const PLOT: DiaryPlot = { id: 'plot-1', name: 'Zone A', areaAcres: 1 };

const DEC_14 = new Date(2026, 11, 14);

const iso = (d: Date | null): string | null => (d ? constants.toIsoDate(d) : null);

/** Loads the options with `first` as the first crop and the planting date set to 14 Dec 2026. */
function loaded(first: CropMasterResponse, others: CropMasterResponse[] = []): NewCropFormState {
  let s = initialNewCropState();
  s = newCropReducer(s, { type: 'set', patch: { plantationDate: formatDisplayDate(DEC_14) } });
  return newCropReducer(s, { type: 'optionsLoaded', plots: [PLOT], crops: [first, ...others] });
}

function pickDate(s: NewCropFormState, field: 'plantation' | 'harvest', date: Date): NewCropFormState {
  const opened = newCropReducer(s, { type: 'openCalendar', field });
  const chosen = newCropReducer(opened, { type: 'set', patch: { selectedCalendarDate: date } });
  return newCropReducer(chosen, { type: 'confirmDate' });
}

describe('BR-301: suggestHarvestDate (pure)', () => {
  it('BR-301: Beans (70 days) planted 2026-12-14 suggests 2027-02-22', () => {
    const s = suggestHarvestDate(BEANS, DEC_14);
    expect(s.kind).toBe('date');
    expect(s.kind === 'date' ? iso(s.date) : null).toBe('2027-02-22');
    expect(s.kind === 'date' ? s.days : null).toBe(70);
  });

  it('BR-301: a range crop ("90 - 120 days") uses the minimum', () => {
    const s = suggestHarvestDate(CARROT, DEC_14);
    expect(s.kind === 'date' ? s.days : null).toBe(90);
    expect(s.kind === 'date' ? iso(s.date) : null).toBe('2027-03-14');
  });

  it('BR-301: a missing or unparsable duration gives no suggestion (never 75 days)', () => {
    expect(suggestHarvestDate(NO_DURATION, DEC_14)).toEqual({ kind: 'unknown' });
    expect(suggestHarvestDate(MONTHS_TEXT, DEC_14)).toEqual({ kind: 'unknown' });
    expect(suggestHarvestDate(crop('cm-x', 'X'), DEC_14)).toEqual({ kind: 'unknown' });
    expect(suggestHarvestDate(undefined, DEC_14)).toEqual({ kind: 'unknown' });
  });

  it('BR-301: a perennial crop gives no exact date, even when it has a duration', () => {
    expect(suggestHarvestDate(AVOCADO, DEC_14)).toEqual({ kind: 'perennial' });
  });
});

describe('BR-301: the New Crop form state', () => {
  it('BR-301: picking Beans with a 14 Dec 2026 planting date fills 22 Feb 2027', () => {
    const s = loaded(BEANS);
    expect(s.expectedHarvestDate).toBe('22 Feb 2027');
  });

  it('BR-301: changing the planting date moves a suggested (not hand-picked) date', () => {
    const s = pickDate(loaded(BEANS), 'plantation', new Date(2027, 0, 1));
    expect(s.expectedHarvestDate).toBe('12 Mar 2027');
  });

  it('BR-301: switching crop re-suggests from the new crop, and clears it for a perennial or unknown crop', () => {
    let s = loaded(BEANS, [CARROT, AVOCADO, NO_DURATION]);
    s = newCropReducer(s, { type: 'selectCrop', crop: CARROT });
    expect(s.expectedHarvestDate).toBe('14 Mar 2027');
    s = newCropReducer(s, { type: 'selectCrop', crop: AVOCADO });
    expect(s.expectedHarvestDate).toBe('');
    s = newCropReducer(s, { type: 'selectCrop', crop: NO_DURATION });
    expect(s.expectedHarvestDate).toBe('');
  });

  it('BR-301: a perennial first crop starts with an empty expected harvest date', () => {
    expect(loaded(AVOCADO).expectedHarvestDate).toBe('');
  });

  it('BR-301: before any crop is known the expected harvest date is empty (no fixed default)', () => {
    expect(initialNewCropState().expectedHarvestDate).toBe('');
  });

  it('BR-301: a hand-picked harvest date is not overwritten by a later planting-date or crop change', () => {
    let s = pickDate(loaded(BEANS, [CARROT, AVOCADO]), 'harvest', new Date(2027, 4, 5));
    expect(s.expectedHarvestDate).toBe('5 May 2027');
    s = pickDate(s, 'plantation', new Date(2027, 0, 1));
    expect(s.plantationDate).toBe('1 Jan 2027');
    expect(s.expectedHarvestDate).toBe('5 May 2027');
    s = newCropReducer(s, { type: 'selectCrop', crop: CARROT });
    expect(s.expectedHarvestDate).toBe('5 May 2027');
    s = newCropReducer(s, { type: 'selectCrop', crop: AVOCADO });
    expect(s.expectedHarvestDate).toBe('5 May 2027');
  });

  it('BR-301: opening the harvest calendar while it is empty starts at the planting date', () => {
    const s = newCropReducer(loaded(AVOCADO), { type: 'openCalendar', field: 'harvest' });
    expect(iso(s.selectedCalendarDate)).toBe('2026-12-14');
  });
});

describe('BR-301: saving', () => {
  it('BR-301: an empty expected harvest date is left out of the request; a set one is sent as YYYY-MM-DD', () => {
    expect(optionalIsoDate('')).toBeUndefined();
    expect(optionalIsoDate('  ')).toBeUndefined();
    expect(optionalIsoDate('22 Feb 2027')).toBe('2027-02-22');
  });
});

describe('BR-301: the fixed default is gone', () => {
  it('BR-301: newCrop/constants no longer exports DEFAULT_MATURITY_DAYS or addMaturityDays', () => {
    expect(constants).not.toHaveProperty('DEFAULT_MATURITY_DAYS');
    expect(constants).not.toHaveProperty('addMaturityDays');
  });
});

// ── Dates step rendering ────────────────────────────────────────────────────

const textOf = (n: ReactTestInstance | string): string =>
  typeof n === 'string' ? n : n.children.map(textOf).join('');

function formFor(state: NewCropFormState): NewCropFormApi {
  return {
    state,
    set: vi.fn(),
    optionsLoaded: vi.fn(),
    selectCrop: vi.fn(),
    selectZone: vi.fn(),
    openCalendar: vi.fn(),
    prevMonth: vi.fn(),
    nextMonth: vi.fn(),
    confirmDate: vi.fn(),
  };
}

const validation = { onBlur: vi.fn(), messageFor: () => undefined };

function renderStep(state: NewCropFormState): string {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<DatesGradeStep form={formFor(state)} validation={validation as never} />);
  });
  return textOf(tree.root);
}

describe('BR-301: the dates step', () => {
  it('BR-301: Beans shows the crop’s own 70 days in the suggestion note, never 75', () => {
    const out = renderStep(loaded(BEANS));
    expect(out).toContain(nt('dates.autoSuggested', { days: 70, crop: 'Beans' }));
    expect(out).toContain('22 Feb 2027');
    expect(out).not.toContain('75');
  });

  it('BR-301: a perennial crop shows the hint and an empty (placeholder) harvest date', () => {
    const out = renderStep(loaded(AVOCADO));
    expect(out).toContain(nt('dates.perennialHint'));
    expect(out).toContain(nt('dates.harvestPlaceholder'));
    expect(out).not.toContain(nt('dates.autoSuggested', { days: 365, crop: 'Avocado' }));
  });

  it('BR-301: a crop without days to harvest shows the not-set hint and no suggestion', () => {
    const out = renderStep(loaded(NO_DURATION));
    expect(out).toContain(nt('dates.noDurationHint', { crop: 'Mystery' }));
    expect(out).toContain(nt('dates.harvestPlaceholder'));
    expect(out).not.toContain('75');
  });

  it('BR-301: a hand-picked date shows no auto-suggested note', () => {
    const out = renderStep(pickDate(loaded(BEANS), 'harvest', new Date(2027, 4, 5)));
    expect(out).toContain('5 May 2027');
    expect(out).not.toContain(nt('dates.autoSuggested', { days: 70, crop: 'Beans' }));
  });

  it('BR-301: the new strings have Tamil translations', () => {
    setLocale('ta');
    for (const key of ['dates.perennialHint', 'dates.harvestPlaceholder', 'dates.noDurationHint']) {
      const value = nt(key, { crop: 'X' });
      expect(value).not.toContain('farmer.crops');
      expect(value).not.toMatch(/[A-Za-z]{4,}/);
    }
  });
});
