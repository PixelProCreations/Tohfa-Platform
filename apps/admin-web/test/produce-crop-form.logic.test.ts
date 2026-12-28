/** Add / Edit Crop Type: fields, stages (BR-264), bodies (BR-257), reference values (BR-307). Run with `npm run test:unit`. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CROP_FIELD_MAX,
  STAGE_LIMITS,
  addStage,
  applyPattern,
  attributeOptionsFor,
  buildCreateBody,
  buildUpdateBody,
  canonicalGrades,
  categoryLabel,
  cropFormFromMaster,
  cropFormProblem,
  emptyCropForm,
  growthStagesBody,
  hasAnyStageDays,
  harvestDaysFromText,
  moveStage,
  offeredCategories,
  removeStage,
  renameStage,
  seasonLabelFor,
  setStageDays,
  stageRowsFromDto,
  stageTotal,
  validateStages,
  type CropFormValues,
  type StageRow,
} from '../src/app/features/produce/produce-crop-form.logic';
import {
  buildCropReferencePutBody,
  cropReferenceFormFrom,
  referenceProblemText,
  sanitizeDecimal,
  validateCropReferenceForm,
} from '../src/app/features/produce/produce-crop-reference.logic';
import type { CropMasterDto } from '../src/app/features/produce/produce.types';

const row = (id: string, name: string, days: string, nameTa: string | null = null): StageRow => ({ id, name, nameTa, days });
const cats = [{ id: 'k1', slug: 'vegetables', name: 'Vegetables', sortOrder: 1 }, { id: 'k2', slug: 'teas', name: 'Teas', sortOrder: 0 }];
const filled = (over: Partial<CropFormValues> = {}): CropFormValues => ({
  ...emptyCropForm(), name: 'Carrot', categoryId: 'k1', scientificName: 'Daucus carota', family: 'Apiaceae', classification: 'Root Crop',
  variety: 'Nantes', season: 'Rabi', ...over,
});
const check = (form: CropFormValues, original?: CropFormValues, status: 'ready' | 'loading' | 'error' = 'ready') =>
  cropFormProblem(form, offeredCategories(cats), status, original);

describe('BR-257: required fields', () => {
  it('allows names up to 120 characters', () => {
    assert.equal(CROP_FIELD_MAX.name, 120);
  });
  it('asks for each starred field, top to bottom', () => {
    assert.equal(check(filled()), null);
    assert.equal(check(filled({ name: ' ' }))?.message, 'Please enter a crop name.');
    assert.equal(check(filled({ categoryId: undefined }))?.message, 'Please fill in Crop category.');
    assert.equal(check(filled({ scientificName: '' }))?.message, 'Please fill in Scientific Name.');
    assert.equal(check(filled({ family: '' }))?.message, 'Please fill in Crop Family.');
    assert.equal(check(filled({ classification: '' }))?.message, 'Please fill in Crop type / Classification.');
    assert.equal(check(filled({ variety: '' }))?.message, 'Please fill in Species / Variety.');
    assert.equal(check(filled({ season: '' }))?.message, 'Please fill in Suitable Season.');
  });
  it('says the categories are not loaded rather than missing', () => {
    assert.deepEqual(check(filled({ categoryId: undefined }), undefined, 'loading'), {
      title: 'Could not save', message: 'Crop categories have not loaded yet. Please try again.',
    });
  });
  it('lets an edit keep a starred field that was already empty, never blank a set one', () => {
    assert.equal(check(filled({ family: '' }), filled({ family: '' })), null);
    assert.equal(check(filled({ family: '' }), filled())?.message, 'Please fill in Crop Family.');
  });
  it('reports the stage problem last', () => {
    assert.equal(check(filled({ stages: [row('1', '', '3')] }))?.message, 'Every stage with days needs a name.');
  });
});

describe('categories, seasons, grades', () => {
  it('offers every catalog category in order and keeps an unlisted current one', () => {
    const offered = offeredCategories(cats, { id: 'gone', name: null });
    assert.deepEqual(offered.map((c) => c.id), ['k2', 'k1', 'gone']);
    assert.deepEqual(offered.map(categoryLabel), ['Teas', 'Vegetable', 'Current category (inactive)']);
  });
  it('maps months to the closest season', () => {
    assert.equal(seasonLabelFor([11, 12, 1, 2, 3]), 'Rabi');
    assert.equal(seasonLabelFor([6, 7]), 'Kharif');
    assert.equal(seasonLabelFor([]), '');
  });
  it('keeps grades canonical and drops REJECT', () => {
    assert.deepEqual(canonicalGrades(['GRADE_3', 'REJECT', 'GRADE_1', 'GRADE_1']), ['GRADE_1', 'GRADE_3']);
  });
  it('BR-266: reads the option lists defensively', () => {
    assert.deepEqual(attributeOptionsFor({ families: ['A', ' ', 'A', 3 as never] }, 'family'), ['A']);
    assert.deepEqual(attributeOptionsFor(undefined, 'variety'), []);
  });
});

describe('BR-264: growth stages', () => {
  it('fills from a pattern in order, days blank, and records the key', () => {
    const form = applyPattern(emptyCropForm(), {
      key: 'root', name: 'Root', nameTa: null, sortOrder: 1,
      stages: [{ name: 'B', nameTa: null, sortOrder: 2 }, { name: 'A', nameTa: 'அ', sortOrder: 1 }],
    });
    assert.deepEqual(form.stages.map((s) => [s.name, s.nameTa, s.days]), [['A', 'அ', ''], ['B', null, '']]);
    assert.equal(form.growthPatternKey, 'root');
    assert.equal(hasAnyStageDays(form.stages), false);
  });
  it('edits rows: rename drops Tamil, days digits only, move swaps, add stops at 20', () => {
    const rows = [row('1', 'A', '3', 'அ'), row('2', 'B', '4')];
    assert.deepEqual(renameStage(rows, '1', 'AA')[0], row('1', 'AA', '3'));
    assert.equal(setStageDays(rows, '2', '1x2')[1]?.days, '12');
    assert.deepEqual(moveStage(rows, '2', -1).map((r) => r.id), ['2', '1']);
    assert.deepEqual(moveStage(rows, '1', -1).map((r) => r.id), ['1', '2']);
    assert.deepEqual(removeStage(rows, '1').map((r) => r.id), ['2']);
    assert.equal(stageTotal([...rows, row('3', '', '')]), 7);
    let many: StageRow[] = [];
    for (let i = 0; i < 25; i += 1) many = addStage(many);
    assert.equal(many.length, STAGE_LIMITS.maxStages);
  });
  it('validates only rows with days: names 1..80 unique, days up to 3650', () => {
    assert.equal(validateStages([row('1', '', '0')]), undefined);
    assert.equal(validateStages([row('1', ' ', '1')]), 'stageNameMissing');
    assert.equal(validateStages([row('1', 'x'.repeat(81), '1')]), 'stageNameTooLong');
    assert.equal(validateStages([row('1', 'Fruit  set', '1'), row('2', ' fruit set', '1')]), 'stageNameDuplicate');
    assert.equal(validateStages([row('1', 'A', '3650')]), undefined);
    assert.equal(validateStages([row('1', 'A', '3651')]), 'stageDaysTooLarge');
    assert.equal(validateStages(Array.from({ length: 21 }, (_, i) => row(String(i), `S${i}`, '1'))), 'tooManyStages');
  });
  it('sends rows with days only', () => {
    assert.deepEqual(growthStagesBody([row('1', ' A ', '3', 'அ'), row('2', 'B', '')]), [{ name: 'A', nameTa: 'அ', days: 3 }]);
    assert.equal(stageRowsFromDto([{ stageCode: 'fruit_setting', name: '', nameTa: null, days: 5 }])[0]?.name, 'Fruit setting');
  });
});

describe('BR-257: bodies', () => {
  const master: CropMasterDto = {
    id: 'c1', slug: 'carrot', name: 'Carrot', nameTa: 'கேரட்', categoryId: 'k1', botanicalName: 'Daucus carota', defaultUnit: 'KG',
    seasonMonths: [11, 12, 1, 2, 3], shelfLifeDays: null, iconKey: null, isActive: true, durationDays: '90 days',
    supportedGrades: ['GRADE_1'], growthStages: [{ stageCode: null, name: 'A', nameTa: null, days: 3 }], growthPatternKey: 'root',
  };
  it('creates with trimmed values and no slug', () => {
    assert.deepEqual(buildCreateBody(filled({ name: ' Carrot ', harvestDays: '90', grades: ['GRADE_2', 'GRADE_1'] }), 'k1'), {
      name: 'Carrot', categoryId: 'k1', botanicalName: 'Daucus carota', seasonMonths: [11, 12, 1, 2, 3], durationDays: '90 days',
      supportedGrades: ['GRADE_1', 'GRADE_2'], family: 'Apiaceae', classification: 'Root Crop', variety: 'Nantes',
    });
  });
  it('patches nothing when nothing changed, and only the changed fields otherwise', () => {
    const original = cropFormFromMaster(master);
    assert.deepEqual(buildUpdateBody(cropFormFromMaster(master), original, 'k1', 'k1'), {});
    assert.deepEqual(buildUpdateBody({ ...original, localName: '', harvestDays: '', grades: [], stages: [] }, original, 'k2', 'k1'), {
      nameTa: null, categoryId: 'k2', durationDays: null, supportedGrades: [], growthStages: [],
    });
  });
  it('shows a stored duration only in the shape the field holds', () => {
    assert.equal(harvestDaysFromText('90 days'), '90');
    assert.equal(harvestDaysFromText('90 - 120 days'), '');
  });
});

describe('BR-307: reference values', () => {
  const f = (over = {}) => ({ soilPhMin: '', soilPhMax: '', nKgPerHa: '', pKgPerHa: '', kKgPerHa: '', note: '', ...over });
  const text = (over: object) => { const p = validateCropReferenceForm(f(over)); return p === null ? null : referenceProblemText(p); };
  it('takes a pH pair in 0..14 with one decimal, both or neither, min not above max', () => {
    assert.equal(text({}), null);
    assert.equal(text({ soilPhMin: '0', soilPhMax: '14' }), null);
    assert.equal(text({ soilPhMin: '5', soilPhMax: '14.1' }), 'Soil pH must be a number from 0 to 14.');
    assert.equal(text({ soilPhMin: '5.55', soilPhMax: '6' }), 'Soil pH has at most one decimal place.');
    assert.equal(text({ soilPhMin: '5' }), 'Enter both soil pH min and soil pH max, or leave both empty.');
    assert.equal(text({ soilPhMin: '7', soilPhMax: '6' }), 'Soil pH min must not be higher than soil pH max.');
  });
  it('bounds N, P, K and the note', () => {
    assert.equal(text({ nKgPerHa: '999999.99' }), null);
    assert.equal(text({ nKgPerHa: '1000000' }), 'Nitrogen (N), kg per hectare must be at most 999999.99.');
    assert.equal(text({ kKgPerHa: '1.234' }), 'Potassium (K), kg per hectare has at most two decimal places.');
    assert.equal(text({ pKgPerHa: '.' }), 'Phosphorus (P), kg per hectare must be a number of 0 or more.');
    assert.equal(text({ note: 'x'.repeat(2000) }), null);
    assert.equal(text({ note: 'x'.repeat(2001) }), 'Keep the note to 2000 characters or fewer.');
  });
  it('fills, sanitises and sends null for empty', () => {
    assert.equal(sanitizeDecimal('a1.2.3'), '1.23');
    assert.deepEqual(cropReferenceFormFrom(undefined), f());
    assert.deepEqual(buildCropReferencePutBody(f({ soilPhMin: '5.5', soilPhMax: '7', note: ' ' })), {
      soilPhMin: 5.5, soilPhMax: 7, nKgPerHa: null, pKgPerHa: null, kKgPerHa: null, note: null,
    });
  });
});
