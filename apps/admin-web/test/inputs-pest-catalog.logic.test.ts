/**
 * Inputs & Pest: pure decisions behind the approved inputs views (ported from the mobile tests) (BR-235, BR-304, BR-305):
 * list query, DTO -> row, create / PATCH payloads, N/P/K and PHI checks, approve / reject.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ApprovedInputDto } from '../src/app/features/inputs-pest/inputs-pest.types';
import {
  basicRows,
  buildCreateInputBody,
  buildReviewBody,
  buildUpdateInputBody,
  canReview,
  checkNpk,
  compositionRows,
  checkPhi,
  dtoToRow,
  EMPTY_INPUT_FORM,
  formatNpkTotal,
  formValuesFromDto,
  listInputsQuery,
  npkTotal,
  parseCrops,
  recordsText,
  reviewValuesFromDto,
  splitDosage,
  joinDosage,
  statusFilterToStatus,
  validateInputForm,
  visibleErrors,
  type InputFormValues,
} from '../src/app/features/inputs-pest/inputs-catalog.logic';
import { NO_VALUE } from '../src/app/features/inputs-pest/inputs-pest.strings';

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
    assert.equal(statusFilterToStatus('All'), undefined);
    assert.equal(statusFilterToStatus('Approved'), 'APPROVED');
    assert.equal(statusFilterToStatus('Pending'), 'PENDING');
    assert.equal(statusFilterToStatus('Inactive'), 'INACTIVE');
  });

  it('builds the query with a trimmed search and omits empties', () => {
    assert.deepEqual(listInputsQuery('All', ''), {});
    assert.deepEqual(listInputsQuery('All', '   '), {});
    assert.deepEqual(listInputsQuery('Pending', ' neem '), { status: 'PENDING', search: 'neem' });
  });
});

describe('DTO -> row', () => {
  it('takes the status label from the server status only and never defaults to Approved', () => {
    assert.equal(dtoToRow(dto({ status: 'PENDING' }), false).status, 'Pending');
    assert.equal(dtoToRow(dto({ status: 'INACTIVE' }), false).status, 'Inactive');
    const unknown = dtoToRow(dto({ status: 'WEIRD' as never }), false);
    assert.equal(unknown.status, NO_VALUE);
    assert.equal(unknown.statusCode, undefined);
  });

  it('dashes missing values (a PENDING farmer request has no category or manufacturer)', () => {
    const row = dtoToRow(dto({ status: 'PENDING', category: null, manufacturer: null, code: 'REQ-0A1B2C3D' }), false);
    assert.equal(row.category, NO_VALUE);
    assert.equal(row.manufacturer, NO_VALUE);
    assert.equal(row.applicableCrops, NO_VALUE);
    assert.equal(row.updatedBy, NO_VALUE);
    assert.equal(row.code, 'REQ-0A1B2C3D');
  });

  it('formats dates, joins crops, carries the real row and the edit gate', () => {
    const d = dto({ applicableCrops: ['Tomato', 'Cabbage'], referenceNote: 'please add', approvedAt: '2026-12-11T04:30:00.000Z' });
    const row = dtoToRow(d, true);
    assert.equal(row.updatedDate.includes('2026'), true);
    assert.equal(row.requestedDate.includes('2026'), true);
    assert.equal(row.approvedDate.includes('2026'), true);
    assert.equal(row.applicableCrops, 'Tomato, Cabbage');
    assert.equal(row.referenceNote, 'please add');
    assert.equal(row.hasEdit, true);
    assert.equal(row.dto, d);
    assert.equal(dtoToRow(d, false).hasEdit, false);
  });
});

describe('dosage, crops', () => {
  it('splits crops on commas, trims and drops empties', () => {
    assert.deepEqual(parseCrops(' Tomato, ,Cabbage ,, '), ['Tomato', 'Cabbage']);
    assert.deepEqual(parseCrops(''), []);
  });

  it('joins dosage and unit, ignoring a unit with no dosage', () => {
    assert.equal(joinDosage('5', 'mL / litre'), '5 mL / litre');
    assert.equal(joinDosage(' 5 ', ''), '5');
    assert.equal(joinDosage('', 'mL / litre'), '');
  });

  it('splits a trailing picker unit off the stored dosage, else keeps the whole text', () => {
    assert.deepEqual(splitDosage('5 mL / litre'), { dosage: '5', unit: 'mL / litre' });
    assert.deepEqual(splitDosage('2-3 kg / acre'), { dosage: '2-3', unit: 'kg / acre' });
    assert.deepEqual(splitDosage('5 ml per pump'), { dosage: '5 ml per pump', unit: '' });
    assert.deepEqual(splitDosage(null), { dosage: '', unit: '' });
  });

  it('opens an edit with the server values and no invented default unit', () => {
    assert.equal(EMPTY_INPUT_FORM.unit, '');
    const v = formValuesFromDto(
      dto({ registrationId: 'CIB-9', composition: 'Azadirachtin', dosage: '5 mL / litre', applicableCrops: ['Tomato'], nitrogenPct: 4, phiDays: 3 }),
    );
    assert.equal(v.registrationId, 'CIB-9');
    assert.equal(v.composition, 'Azadirachtin');
    assert.equal(v.dosage, '5');
    assert.equal(v.unit, 'mL / litre');
    assert.equal(v.applicableCrops, 'Tomato');
    assert.equal(v.nitrogenPct, '4');
    assert.equal(v.phiDays, '3');
    assert.equal(formValuesFromDto(dto()).unit, '');
  });
});

describe('BR-304: N/P/K and PHI checks', () => {
  it('accepts 0-100 with at most two decimals, empty means not set', () => {
    assert.deepEqual(checkNpk(''), { ok: true, value: null });
    assert.deepEqual(checkNpk('0'), { ok: true, value: 0 });
    assert.deepEqual(checkNpk('100'), { ok: true, value: 100 });
    assert.deepEqual(checkNpk('12.34'), { ok: true, value: 12.34 });
  });

  it('rejects out-of-range, more than two decimals and non-numbers with distinct messages', () => {
    assert.deepEqual(checkNpk('100.01'), { ok: false, error: 'inputsCatalog.form.error.npkRange' });
    assert.deepEqual(checkNpk('-1'), { ok: false, error: 'inputsCatalog.form.error.npkRange' });
    assert.deepEqual(checkNpk('1.234'), { ok: false, error: 'inputsCatalog.form.error.npkDecimals' });
    assert.deepEqual(checkNpk('abc'), { ok: false, error: 'inputsCatalog.form.error.npkNumber' });
  });

  it('PHI is a whole number of days 0-365', () => {
    assert.deepEqual(checkPhi(''), { ok: true, value: null });
    assert.deepEqual(checkPhi('365'), { ok: true, value: 365 });
    assert.equal(checkPhi('366').ok, false);
    assert.equal(checkPhi('1.5').ok, false);
    assert.equal(checkPhi('-1').ok, false);
  });

  it('the total hint sums in hundredths (0.1 + 0.2 shows 0.3), null when nothing is entered', () => {
    assert.equal(npkTotal('', '', ''), null);
    assert.equal(npkTotal('0.1', '0.2', ''), 0.3);
    assert.equal(formatNpkTotal(npkTotal('10', '20.5', '30.25')!), '60.75');
  });

  it('blocks a total above 100 and an invalid value', () => {
    assert.deepEqual(validateInputForm({ ...FILLED, nitrogenPct: '50', phosphorusPct: '30', potassiumPct: '20' }), {});
    assert.equal(validateInputForm({ ...FILLED, nitrogenPct: '50', phosphorusPct: '30', potassiumPct: '20.01' }).npkTotal, 'inputsCatalog.form.error.npkTotal');
    assert.equal(validateInputForm({ ...FILLED, nitrogenPct: '1.234' }).nitrogenPct, 'inputsCatalog.form.error.npkDecimals');
    assert.equal(validateInputForm({ ...FILLED, phiDays: '400' }).phiDays, 'inputsCatalog.form.error.phi');
  });

  it('requires name, code (2-60), category (2+) and manufacturer', () => {
    const errors = validateInputForm(EMPTY_INPUT_FORM);
    assert.deepEqual(Object.keys(errors).sort(), ['category', 'code', 'manufacturer', 'name']);
    assert.equal(validateInputForm({ ...FILLED, code: 'X'.repeat(61) }).code, 'inputsCatalog.form.error.code');
    assert.equal(validateInputForm({ ...FILLED, category: 'A' }).category, 'inputsCatalog.form.error.category');
  });
});

describe('create payload', () => {
  it('BR-305: an admin-created input is saved APPROVED, not the server default PENDING', () => {
    assert.equal(buildCreateInputBody(FILLED).status, 'APPROVED');
  });

  it('BR-305: the form blocks a create without category or manufacturer (both required for APPROVED)', () => {
    const errors = validateInputForm({ ...FILLED, category: '', manufacturer: '' });
    assert.notEqual(errors.category, undefined);
    assert.notEqual(errors.manufacturer, undefined);
  });

  it('BR-305: an edit body never carries status unless the status control changed it', () => {
    assert.equal('status' in buildUpdateInputBody(FILLED, { ...FILLED, name: 'Neem cake 2' }), false);
  });

  it('sends the four required fields trimmed and omits every empty optional field', () => {
    assert.deepEqual(buildCreateInputBody(FILLED), { code: 'NEEM-01', name: 'Neem cake', category: 'Soil input', manufacturer: 'Agro Co', status: 'APPROVED' });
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
    assert.deepEqual(body, {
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
    assert.equal('brand' in body, false);
    assert.equal('safetyNotes' in body, false);
  });
});

describe('PATCH payload', () => {
  const start = formValuesFromDto(
    dto({ registrationId: 'CIB-9', composition: 'Aza', dosage: '5 mL / litre', applicableCrops: ['Tomato'], inputType: 'PESTICIDE', defaultUnit: 'ML', nitrogenPct: 4, phiDays: 3 }),
  );

  it('sends nothing when nothing changed', () => {
    assert.deepEqual(buildUpdateInputBody(start, { ...start }), {});
    // Whitespace-only edits are not changes.
    assert.deepEqual(buildUpdateInputBody(start, { ...start, composition: ' Aza ' }), {});
  });

  it('sends only the changed fields', () => {
    assert.deepEqual(buildUpdateInputBody(start, { ...start, name: 'Neem oil', nitrogenPct: '5', unit: 'g / litre' }), {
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
    assert.deepEqual(buildUpdateInputBody(start, cleared), {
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
    assert.equal('category' in body, false);
    assert.equal('manufacturer' in body, false);
    assert.notEqual(validateInputForm({ ...start, category: '' }).category, undefined);
    assert.notEqual(validateInputForm({ ...start, manufacturer: '' }).manufacturer, undefined);
  });
});

describe('BR-305: approve / reject a farmer request', () => {
  it('prefills the review fields from the row, empty when null, never a placeholder', () => {
    assert.deepEqual(reviewValuesFromDto(dto({ category: null, manufacturer: null })), { category: '', manufacturer: '', reason: '' });
    assert.deepEqual(reviewValuesFromDto(dto()), { category: 'Soil input', manufacturer: 'Agro Co', reason: '' });
  });

  it('BR-305: approve sends status APPROVED with category and manufacturer', () => {
    assert.deepEqual(buildReviewBody('approve', { category: ' Soil input ', manufacturer: ' Agro ', reason: 'ignored' }), {
      ok: true,
      body: { status: 'APPROVED', category: 'Soil input', manufacturer: 'Agro' },
    });
  });

  it('BR-305: reject sends status INACTIVE with the reason, category and manufacturer', () => {
    assert.deepEqual(buildReviewBody('reject', { category: 'Soil input', manufacturer: 'Agro', reason: ' duplicate ' }), {
      ok: true,
      body: { status: 'INACTIVE', statusReason: 'duplicate', category: 'Soil input', manufacturer: 'Agro' },
    });
  });

  it('BR-305: both are blocked without a category (2+ chars) or a manufacturer; reject also needs a reason', () => {
    assert.deepEqual(buildReviewBody('approve', { category: '', manufacturer: '', reason: '' }), {
      ok: false,
      errors: { category: 'inputsCatalog.review.error.category', manufacturer: 'inputsCatalog.review.error.manufacturer' },
    });
    assert.equal(buildReviewBody('approve', { category: 'A', manufacturer: 'Agro', reason: '' }).ok, false);
    assert.deepEqual(buildReviewBody('reject', { category: 'Soil', manufacturer: 'Agro', reason: '  ' }), {
      ok: false,
      errors: { reason: 'inputsCatalog.review.error.reason' },
    });
  });

  it('BR-305: review is offered only on a PENDING row and only with inputs.catalog.manage', () => {
    assert.equal(canReview('PENDING', true), true);
    assert.equal(canReview('PENDING', false), false);
    assert.equal(canReview('APPROVED', true), false);
    assert.equal(canReview(undefined, true), false);
  });
});

describe('BR-304: create and edit never leak a mobile-only field', () => {
  it('the form values are exactly the seventeen the server has a column for', () => {
    // Referred pest, validity date, usage purpose, frequency and safety instructions are drawn but never saved (as mobile).
    assert.equal(Object.keys(EMPTY_INPUT_FORM).length, 17);
    for (const key of ['pestDisease', 'validityDate', 'usagePurpose', 'frequency', 'safetyInstructions']) assert.equal(key in EMPTY_INPUT_FORM, false);
  });
  it('name must be at least 2 characters and the code 2 to 60', () => {
    assert.equal(validateInputForm({ ...FILLED, name: ' N ' }).name, 'inputsCatalog.form.error.name');
    assert.equal(validateInputForm({ ...FILLED, name: 'Ne' }).name, undefined);
    assert.equal(validateInputForm({ ...FILLED, code: 'X' }).code, 'inputsCatalog.form.error.code');
    assert.equal(validateInputForm({ ...FILLED, code: 'X'.repeat(60) }).code, undefined);
  });
  it('number errors show while typing, the required ones only after a save attempt', () => {
    const v = { ...EMPTY_INPUT_FORM, phiDays: '999' };
    assert.deepEqual(visibleErrors(v, false), { phiDays: 'inputsCatalog.form.error.phi' });
    assert.deepEqual(Object.keys(visibleErrors(v, true)).sort(), ['category', 'code', 'manufacturer', 'name', 'phiDays']);
  });
});

describe('list count line and detail rows', () => {
  it('counts what is loaded and says when there is more', () => {
    assert.equal(recordsText(undefined, false), NO_VALUE);
    assert.equal(recordsText(0, false), '0 records');
    assert.equal(recordsText(20, true), '20 records loaded');
    assert.equal(recordsText(21, false), '21 records');
  });
  it('shows stored values or the dash, and totals N+P+K exactly', () => {
    const rows = compositionRows(dto({ nitrogenPct: 0.1, phosphorusPct: 0.2, phiDays: 0, inputType: 'BIO_INPUT', defaultUnit: 'ML' }));
    const value = (label: string) => rows.find((r) => r.label === label)?.value;
    assert.equal(value('Total N+P+K %'), '0.3');
    assert.equal(value('PHI (days before harvest)'), '0');
    assert.equal(value('Input type'), 'Bio-input');
    assert.equal(value('Default unit'), 'mL');
    assert.equal(value('Potassium (K) %'), NO_VALUE);
    assert.equal(value('Dosage'), NO_VALUE);
  });
  it('the registration id is the server column, never derived from the code', () => {
    assert.equal(basicRows(dto()).find((r) => r.label === 'Registration ID')?.value, NO_VALUE);
    assert.equal(basicRows(dto({ registrationId: 'CIB-9' })).find((r) => r.label === 'Registration ID')?.value, 'CIB-9');
  });
});
