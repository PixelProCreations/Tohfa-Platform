/**
 * BR-307: the Edit Crop Type "Reference values" card, pure decisions (screens/produce/cropReferenceLogic.ts): the PUT
 * body always has all six keys (empty -> null clears), soil pH both-or-neither and min <= max, the ranges and decimal
 * places, N / P / K >= 0, and the unit text "kg per hectare". Plus the API client's allow-list of the six keys.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const http = vi.hoisted(() => ({ adminGet: vi.fn(), adminPost: vi.fn(), adminPatch: vi.fn(), adminPut: vi.fn(), adminDelete: vi.fn() }));
vi.mock('../api/http', () => http);

import { getCropReferenceValues, putCropReferenceValues, type CropReferenceValuesDto } from '../api/produce';
import enCatalogue from '../i18n/en.json';
import { setLocale, t } from '../i18n';
import {
  NUTRIENT_FIELDS,
  NUTRIENT_LABEL,
  buildCropReferencePutBody,
  cropReferenceFormFrom,
  emptyCropReferenceForm,
  sanitizeDecimal,
  validateCropReferenceForm,
  type CropReferenceForm,
} from '../screens/produce/cropReferenceLogic';

const SIX_KEYS = ['kKgPerHa', 'nKgPerHa', 'note', 'pKgPerHa', 'soilPhMax', 'soilPhMin'];
const form = (over: Partial<CropReferenceForm> = {}): CropReferenceForm => ({ ...emptyCropReferenceForm(), ...over });

beforeEach(() => {
  vi.clearAllMocks();
  setLocale('en');
});

describe('BR-307: PUT body', () => {
  it('always carries all six keys; an empty form clears everything with nulls', () => {
    const body = buildCropReferencePutBody(form());
    expect(Object.keys(body).sort()).toEqual(SIX_KEYS);
    expect(body).toEqual({ soilPhMin: null, soilPhMax: null, nKgPerHa: null, pKgPerHa: null, kKgPerHa: null, note: null });
  });

  it('numbers are sent as numbers, trimmed; a blank note is null', () => {
    const body = buildCropReferencePutBody(
      form({ soilPhMin: ' 5.5 ', soilPhMax: '6.8', nKgPerHa: '120', pKgPerHa: '60.25', kKgPerHa: '', note: '  ' }),
    );
    expect(body).toEqual({ soilPhMin: 5.5, soilPhMax: 6.8, nKgPerHa: 120, pKgPerHa: 60.25, kKgPerHa: null, note: null });
    expect(buildCropReferencePutBody(form({ note: ' Split N in two doses ' })).note).toBe('Split N in two doses');
  });

  it('round-trips the server set into the form and back', () => {
    const dto: CropReferenceValuesDto = {
      cropId: 'c1',
      soilPhMin: 6,
      soilPhMax: 7.5,
      nKgPerHa: 100,
      pKgPerHa: null,
      kKgPerHa: 80.5,
      note: 'n',
      updatedBy: 'u1',
      updatedAt: '2026-12-15T10:00:00Z',
    };
    const f = cropReferenceFormFrom(dto);
    expect(f).toEqual({ soilPhMin: '6', soilPhMax: '7.5', nKgPerHa: '100', pKgPerHa: '', kKgPerHa: '80.5', note: 'n' });
    expect(buildCropReferencePutBody(f)).toEqual({ soilPhMin: 6, soilPhMax: 7.5, nKgPerHa: 100, pKgPerHa: null, kKgPerHa: 80.5, note: 'n' });
    expect(cropReferenceFormFrom(undefined)).toEqual(emptyCropReferenceForm());
  });

  it('the API client PUTs exactly the six keys to the crop path, and GETs the same path', async () => {
    http.adminPut.mockResolvedValue({});
    const stray = { ...buildCropReferencePutBody(form({ soilPhMin: '6', soilPhMax: '7' })), cropId: 'c1' } as never;
    await putCropReferenceValues('c 1', stray);
    expect(http.adminPut).toHaveBeenCalledWith('/admin/crop-master/c%201/reference-values', {
      soilPhMin: 6,
      soilPhMax: 7,
      nKgPerHa: null,
      pKgPerHa: null,
      kKgPerHa: null,
      note: null,
    });
    http.adminGet.mockResolvedValue({});
    await getCropReferenceValues('c1');
    expect(http.adminGet).toHaveBeenCalledWith('/admin/crop-master/c1/reference-values', undefined, undefined);
  });
});

describe('BR-307: validation', () => {
  it('an empty card is valid (it clears the set)', () => {
    expect(validateCropReferenceForm(form())).toBeNull();
  });

  it('soil pH: both or neither', () => {
    expect(validateCropReferenceForm(form({ soilPhMin: '6' }))?.key).toBe('produce.addCrop.reference.error.phPair');
    expect(validateCropReferenceForm(form({ soilPhMax: '7' }))?.key).toBe('produce.addCrop.reference.error.phPair');
    expect(validateCropReferenceForm(form({ soilPhMin: '6', soilPhMax: '7' }))).toBeNull();
  });

  it('soil pH: min <= max (equal is fine)', () => {
    expect(validateCropReferenceForm(form({ soilPhMin: '7.1', soilPhMax: '7' }))?.key).toBe('produce.addCrop.reference.error.phOrder');
    expect(validateCropReferenceForm(form({ soilPhMin: '7', soilPhMax: '7.0' }))).toBeNull();
  });

  it('soil pH: 0 to 14, one decimal at most', () => {
    expect(validateCropReferenceForm(form({ soilPhMin: '6', soilPhMax: '14.5' }))?.key).toBe('produce.addCrop.reference.error.phRange');
    expect(validateCropReferenceForm(form({ soilPhMin: '0', soilPhMax: '14' }))).toBeNull();
    expect(validateCropReferenceForm(form({ soilPhMin: '6.55', soilPhMax: '7' }))?.key).toBe('produce.addCrop.reference.error.phDecimals');
    expect(validateCropReferenceForm(form({ soilPhMin: '.', soilPhMax: '7' }))?.key).toBe('produce.addCrop.reference.error.phRange');
  });

  it('N / P / K: a number >= 0 with at most two decimals, at most 999999.99', () => {
    for (const field of NUTRIENT_FIELDS) {
      expect(validateCropReferenceForm(form({ [field]: '-1' }))).toEqual({ key: 'produce.addCrop.reference.error.npkNumber', field });
      expect(validateCropReferenceForm(form({ [field]: '1.234' }))).toEqual({ key: 'produce.addCrop.reference.error.npkDecimals', field });
      expect(validateCropReferenceForm(form({ [field]: '1000000' }))).toEqual({
        key: 'produce.addCrop.reference.error.npkMax',
        field,
        max: 999_999.99,
      });
      expect(validateCropReferenceForm(form({ [field]: '0' }))).toBeNull();
      expect(validateCropReferenceForm(form({ [field]: '999999.99' }))).toBeNull();
    }
  });

  it('the note keeps the 2000-character limit', () => {
    expect(validateCropReferenceForm(form({ note: 'x'.repeat(2001) }))?.key).toBe('produce.addCrop.reference.error.noteTooLong');
    expect(validateCropReferenceForm(form({ note: 'x'.repeat(2000) }))).toBeNull();
  });

  it('typing keeps digits and one point only (no minus sign)', () => {
    expect(sanitizeDecimal('-12.3.4a')).toBe('12.34');
    expect(sanitizeDecimal('6,5')).toBe('65');
  });
});

describe('BR-307: units say kg per hectare', () => {
  it('each nutrient label and the unit note say "kg per hectare" in English', () => {
    for (const field of NUTRIENT_FIELDS) expect(t(NUTRIENT_LABEL[field])).toContain('kg per hectare');
    expect(t('produce.addCrop.reference.unitNote')).toContain('per hectare');
    expect((enCatalogue as Record<string, string>)['produce.addCrop.reference.npkPlaceholder']).toContain('kg per hectare');
  });
});
