/**
 * Pure decisions behind the admin approved-inputs screens (BR-235, BR-304, BR-305):
 * list query, DTO -> row, create / PATCH payloads, N/P/K and PHI checks, approve / reject.
 */
import { describe, expect, it } from 'vitest';
import type { ApprovedInputDto } from '../api/inputs';
import {
  buildCreateInputBody,
  buildReviewBody,
  buildUpdateInputBody,
  canReview,
  checkNpk,
  checkPhi,
  dtoToRow,
  EMPTY_INPUT_FORM,
  formatNpkTotal,
  formValuesFromDto,
  listInputsQuery,
  npkTotal,
  parseCrops,
  reviewValuesFromDto,
  splitDosage,
  joinDosage,
  statusFilterToStatus,
  validateInputForm,
  type InputFormValues,
} from '../screens/inputs/inputFormLogic';
import { ADMIN_NO_VALUE } from '../utils/noValue';

function dto(over: Partial<ApprovedInputDto> = {}): ApprovedInputDto {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'NEEM-01',
    name: 'Neem cake',
    category: 'Soil input',
    subcategory: null,
    farmingType: null,
    manufacturer: 'Agro Co',
    registrationId: null,
    composition: null,
    applicableCrops: [],
    dosage: null,
    applicationMethod: null,
    inputType: null,
    defaultUnit: null,
    phiDays: null,
    nitrogenPct: null,
    phosphorusPct: null,
    potassiumPct: null,
    status: 'APPROVED',
    supportingDocs: [],
    referenceNote: null,
    statusReason: null,
    approvedBy: null,
    approvedAt: null,
    createdBy: null,
    updatedBy: null,
    createdAt: '2026-12-01T04:30:00.000Z',
    updatedAt: '2026-12-10T04:30:00.000Z',
    ...over,
  };
}

const FILLED: InputFormValues = {
  ...EMPTY_INPUT_FORM,
  name: ' Neem cake ',
  code: ' NEEM-01 ',
  category: 'Soil input',
  manufacturer: 'Agro Co',
};

describe('list query and status filter', () => {
  it('maps every filter chip to the status query param (All sends none)', () => {
    expect(statusFilterToStatus('All')).toBeUndefined();
    expect(statusFilterToStatus('Approved')).toBe('APPROVED');
    expect(statusFilterToStatus('Pending')).toBe('PENDING');
    expect(statusFilterToStatus('Inactive')).toBe('INACTIVE');
  });

  it('builds the query with a trimmed search and omits empties', () => {
    expect(listInputsQuery('All', '')).toEqual({});
    expect(listInputsQuery('All', '   ')).toEqual({});
    expect(listInputsQuery('Pending', ' neem ')).toEqual({ status: 'PENDING', search: 'neem' });
  });
});

describe('DTO -> row', () => {
  it('takes the status label from the server status only and never defaults to Approved', () => {
    expect(dtoToRow(dto({ status: 'PENDING' }), false).status).toBe('Pending');
    expect(dtoToRow(dto({ status: 'INACTIVE' }), false).status).toBe('Inactive');
    const unknown = dtoToRow(dto({ status: 'WEIRD' as never }), false);
    expect(unknown.status).toBe(ADMIN_NO_VALUE);
    expect(unknown.statusCode).toBeUndefined();
  });

  it('dashes missing values (a PENDING farmer request has no category or manufacturer)', () => {
    const row = dtoToRow(dto({ status: 'PENDING', category: null, manufacturer: null, code: 'REQ-0A1B2C3D' }), false);
    expect(row.category).toBe(ADMIN_NO_VALUE);
    expect(row.manufacturer).toBe(ADMIN_NO_VALUE);
    expect(row.applicableCrops).toBe(ADMIN_NO_VALUE);
    expect(row.updatedBy).toBe(ADMIN_NO_VALUE);
    expect(row.code).toBe('REQ-0A1B2C3D');
  });

  it('formats dates, joins crops, carries the real row and the edit gate', () => {
    const d = dto({ applicableCrops: ['Tomato', 'Cabbage'], referenceNote: 'please add', approvedAt: '2026-12-11T04:30:00.000Z' });
    const row = dtoToRow(d, true);
    expect(row.updatedDate).toContain('2026');
    expect(row.requestedDate).toContain('2026');
    expect(row.approvedDate).toContain('2026');
    expect(row.applicableCrops).toBe('Tomato, Cabbage');
    expect(row.referenceNote).toBe('please add');
    expect(row.hasEdit).toBe(true);
    expect(row.dto).toBe(d);
    expect(dtoToRow(d, false).hasEdit).toBe(false);
  });
});

describe('dosage, crops', () => {
  it('splits crops on commas, trims and drops empties', () => {
    expect(parseCrops(' Tomato, ,Cabbage ,, ')).toEqual(['Tomato', 'Cabbage']);
    expect(parseCrops('')).toEqual([]);
  });

  it('joins dosage and unit, ignoring a unit with no dosage', () => {
    expect(joinDosage('5', 'mL / litre')).toBe('5 mL / litre');
    expect(joinDosage(' 5 ', '')).toBe('5');
    expect(joinDosage('', 'mL / litre')).toBe('');
  });

  it('splits a trailing picker unit off the stored dosage, else keeps the whole text', () => {
    expect(splitDosage('5 mL / litre')).toEqual({ dosage: '5', unit: 'mL / litre' });
    expect(splitDosage('2-3 kg / acre')).toEqual({ dosage: '2-3', unit: 'kg / acre' });
    expect(splitDosage('5 ml per pump')).toEqual({ dosage: '5 ml per pump', unit: '' });
    expect(splitDosage(null)).toEqual({ dosage: '', unit: '' });
  });

  it('opens an edit with the server values and no invented default unit', () => {
    expect(EMPTY_INPUT_FORM.unit).toBe('');
    const v = formValuesFromDto(
      dto({ registrationId: 'CIB-9', composition: 'Azadirachtin', dosage: '5 mL / litre', applicableCrops: ['Tomato'], nitrogenPct: 4, phiDays: 3 }),
    );
    expect(v.registrationId).toBe('CIB-9');
    expect(v.composition).toBe('Azadirachtin');
    expect(v.dosage).toBe('5');
    expect(v.unit).toBe('mL / litre');
    expect(v.applicableCrops).toBe('Tomato');
    expect(v.nitrogenPct).toBe('4');
    expect(v.phiDays).toBe('3');
    expect(formValuesFromDto(dto()).unit).toBe('');
  });
});

describe('BR-304: N/P/K and PHI checks', () => {
  it('accepts 0-100 with at most two decimals, empty means not set', () => {
    expect(checkNpk('')).toEqual({ ok: true, value: null });
    expect(checkNpk('0')).toEqual({ ok: true, value: 0 });
    expect(checkNpk('100')).toEqual({ ok: true, value: 100 });
    expect(checkNpk('12.34')).toEqual({ ok: true, value: 12.34 });
  });

  it('rejects out-of-range, more than two decimals and non-numbers with distinct messages', () => {
    expect(checkNpk('100.01')).toEqual({ ok: false, error: 'inputsCatalog.form.error.npkRange' });
    expect(checkNpk('-1')).toEqual({ ok: false, error: 'inputsCatalog.form.error.npkRange' });
    expect(checkNpk('1.234')).toEqual({ ok: false, error: 'inputsCatalog.form.error.npkDecimals' });
    expect(checkNpk('abc')).toEqual({ ok: false, error: 'inputsCatalog.form.error.npkNumber' });
  });

  it('PHI is a whole number of days 0-365', () => {
    expect(checkPhi('')).toEqual({ ok: true, value: null });
    expect(checkPhi('365')).toEqual({ ok: true, value: 365 });
    expect(checkPhi('366').ok).toBe(false);
    expect(checkPhi('1.5').ok).toBe(false);
    expect(checkPhi('-1').ok).toBe(false);
  });

  it('the total hint sums in hundredths (0.1 + 0.2 shows 0.3), null when nothing is entered', () => {
    expect(npkTotal('', '', '')).toBeNull();
    expect(npkTotal('0.1', '0.2', '')).toBe(0.3);
    expect(formatNpkTotal(npkTotal('10', '20.5', '30.25')!)).toBe('60.75');
  });

  it('blocks a total above 100 and an invalid value', () => {
    expect(validateInputForm({ ...FILLED, nitrogenPct: '50', phosphorusPct: '30', potassiumPct: '20' })).toEqual({});
    expect(validateInputForm({ ...FILLED, nitrogenPct: '50', phosphorusPct: '30', potassiumPct: '20.01' }).npkTotal).toBe(
      'inputsCatalog.form.error.npkTotal',
    );
    expect(validateInputForm({ ...FILLED, nitrogenPct: '1.234' }).nitrogenPct).toBe('inputsCatalog.form.error.npkDecimals');
    expect(validateInputForm({ ...FILLED, phiDays: '400' }).phiDays).toBe('inputsCatalog.form.error.phi');
  });

  it('requires name, code (2-60), category (2+) and manufacturer', () => {
    const errors = validateInputForm(EMPTY_INPUT_FORM);
    expect(Object.keys(errors).sort()).toEqual(['category', 'code', 'manufacturer', 'name']);
    expect(validateInputForm({ ...FILLED, code: 'X'.repeat(61) }).code).toBe('inputsCatalog.form.error.code');
    expect(validateInputForm({ ...FILLED, category: 'A' }).category).toBe('inputsCatalog.form.error.category');
  });
});

describe('create payload', () => {
  it('BR-305: an admin-created input is saved APPROVED, not the server default PENDING', () => {
    expect(buildCreateInputBody(FILLED).status).toBe('APPROVED');
  });

  it('BR-305: the form blocks a create without category or manufacturer (both required for APPROVED)', () => {
    const errors = validateInputForm({ ...FILLED, category: '', manufacturer: '' });
    expect(errors.category).toBeDefined();
    expect(errors.manufacturer).toBeDefined();
  });

  it('BR-305: an edit body never carries status unless the status control changed it', () => {
    expect(buildUpdateInputBody(FILLED, { ...FILLED, name: 'Neem cake 2' })).not.toHaveProperty('status');
  });

  it('sends the four required fields trimmed and omits every empty optional field', () => {
    expect(buildCreateInputBody(FILLED)).toEqual({ code: 'NEEM-01', name: 'Neem cake', category: 'Soil input', manufacturer: 'Agro Co', status: 'APPROVED' });
  });

  it('maps every set field to its server key (crops split, dosage + unit, Description -> referenceNote)', () => {
    const body = buildCreateInputBody({
      ...FILLED,
      registrationId: ' CIB-9 ',
      description: 'Cold pressed',
      composition: 'Azadirachtin 0.03%',
      applicableCrops: 'Tomato, Cabbage',
      dosage: '5',
      unit: 'mL / litre',
      applicationMethod: 'Foliar spray',
      inputType: 'BIO_INPUT',
      defaultUnit: 'LITRE',
      phiDays: '3',
      nitrogenPct: '4.5',
      phosphorusPct: '1',
      potassiumPct: '0',
    });
    expect(body).toEqual({
      code: 'NEEM-01',
      name: 'Neem cake',
      category: 'Soil input',
      manufacturer: 'Agro Co',
      status: 'APPROVED',
      registrationId: 'CIB-9',
      referenceNote: 'Cold pressed',
      composition: 'Azadirachtin 0.03%',
      applicableCrops: ['Tomato', 'Cabbage'],
      dosage: '5 mL / litre',
      applicationMethod: 'Foliar spray',
      inputType: 'BIO_INPUT',
      defaultUnit: 'LITRE',
      phiDays: 3,
      nitrogenPct: 4.5,
      phosphorusPct: 1,
      potassiumPct: 0,
    });
    // Never the old wrong keys.
    expect(body).not.toHaveProperty('brand');
    expect(body).not.toHaveProperty('safetyNotes');
  });
});

describe('PATCH payload', () => {
  const start = formValuesFromDto(
    dto({ registrationId: 'CIB-9', composition: 'Aza', dosage: '5 mL / litre', applicableCrops: ['Tomato'], inputType: 'PESTICIDE', defaultUnit: 'ML', nitrogenPct: 4, phiDays: 3 }),
  );

  it('sends nothing when nothing changed', () => {
    expect(buildUpdateInputBody(start, { ...start })).toEqual({});
    // Whitespace-only edits are not changes.
    expect(buildUpdateInputBody(start, { ...start, composition: ' Aza ' })).toEqual({});
  });

  it('sends only the changed fields', () => {
    expect(buildUpdateInputBody(start, { ...start, name: 'Neem oil', nitrogenPct: '5', unit: 'g / litre' })).toEqual({
      name: 'Neem oil',
      nitrogenPct: 5,
      dosage: '5 g / litre',
    });
  });

  it('a cleared optional field sends null', () => {
    const cleared: InputFormValues = {
      ...start,
      registrationId: '',
      composition: '',
      dosage: '',
      inputType: '',
      defaultUnit: '',
      phiDays: '',
      nitrogenPct: '',
      applicableCrops: '',
    };
    expect(buildUpdateInputBody(start, cleared)).toEqual({
      registrationId: null,
      composition: null,
      dosage: null,
      inputType: null,
      defaultUnit: null,
      phiDays: null,
      nitrogenPct: null,
      applicableCrops: [],
    });
  });

  it('category and manufacturer are never null (and the form blocks an empty one)', () => {
    const body = buildUpdateInputBody(start, { ...start, category: '', manufacturer: '' });
    expect(body).not.toHaveProperty('category');
    expect(body).not.toHaveProperty('manufacturer');
    expect(validateInputForm({ ...start, category: '' }).category).toBeDefined();
    expect(validateInputForm({ ...start, manufacturer: '' }).manufacturer).toBeDefined();
  });
});

describe('BR-305: approve / reject a farmer request', () => {
  it('prefills the review fields from the row, empty when null, never a placeholder', () => {
    expect(reviewValuesFromDto(dto({ category: null, manufacturer: null }))).toEqual({ category: '', manufacturer: '', reason: '' });
    expect(reviewValuesFromDto(dto())).toEqual({ category: 'Soil input', manufacturer: 'Agro Co', reason: '' });
  });

  it('BR-305: approve sends status APPROVED with category and manufacturer', () => {
    expect(buildReviewBody('approve', { category: ' Soil input ', manufacturer: ' Agro ', reason: 'ignored' })).toEqual({
      ok: true,
      body: { status: 'APPROVED', category: 'Soil input', manufacturer: 'Agro' },
    });
  });

  it('BR-305: reject sends status INACTIVE with the reason, category and manufacturer', () => {
    expect(buildReviewBody('reject', { category: 'Soil input', manufacturer: 'Agro', reason: ' duplicate ' })).toEqual({
      ok: true,
      body: { status: 'INACTIVE', statusReason: 'duplicate', category: 'Soil input', manufacturer: 'Agro' },
    });
  });

  it('BR-305: both are blocked without a category (2+ chars) or a manufacturer; reject also needs a reason', () => {
    expect(buildReviewBody('approve', { category: '', manufacturer: '', reason: '' })).toEqual({
      ok: false,
      errors: { category: 'inputsCatalog.review.error.category', manufacturer: 'inputsCatalog.review.error.manufacturer' },
    });
    expect(buildReviewBody('approve', { category: 'A', manufacturer: 'Agro', reason: '' }).ok).toBe(false);
    expect(buildReviewBody('reject', { category: 'Soil', manufacturer: 'Agro', reason: '  ' })).toEqual({
      ok: false,
      errors: { reason: 'inputsCatalog.review.error.reason' },
    });
  });

  it('BR-305: review is offered only on a PENDING row and only with inputs.catalog.manage', () => {
    expect(canReview('PENDING', true)).toBe(true);
    expect(canReview('PENDING', false)).toBe(false);
    expect(canReview('APPROVED', true)).toBe(false);
    expect(canReview(undefined, true)).toBe(false);
  });
});
