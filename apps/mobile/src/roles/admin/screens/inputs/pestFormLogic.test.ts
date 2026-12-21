/**
 * BR-308 / BR-309: pure payload decisions for the admin Pest Library and Treatment Guide screens.
 */
import { describe, expect, it } from 'vitest';
import type { PestLibraryItem, TreatmentGuideView } from '../../api/pestLibrary';
import type { CropMasterDto } from '../../api/produce';
import {
  activeTogglePayload,
  buildGuideCreate,
  buildGuidePatch,
  buildPestCreate,
  buildPestPatch,
  cropPickerOptions,
  formatAdminDate,
  guideFormFromView,
  guideListQuery,
  methodFromGuideType,
  parseDays,
  pestFormFromItem,
  pestListQuery,
  replaceMethodStep,
  selectedCropNames,
  splitList,
  toggleId,
  validateGuideForm,
  validatePestForm,
} from './pestFormLogic';

const C1 = '11111111-1111-4111-8111-111111111111';
const C2 = '22222222-2222-4222-8222-222222222222';
const IN1 = '33333333-3333-4333-8333-333333333333';
const P1 = '44444444-4444-4444-8444-444444444444';

function pest(over: Partial<PestLibraryItem> = {}): PestLibraryItem {
  return {
    id: 'pest-1',
    name: 'Late blight',
    scientificName: 'Phytophthora infestans',
    category: 'Disease',
    riskLevel: 'High',
    crops: ['Potato'],
    cropIds: [C1],
    season: 'Monsoon',
    symptoms: ['Dark lesions', 'White mould'],
    organicTreatments: ['Copper spray'],
    prevention: ['Rotation'],
    recommendedTreatment: 'Remove infected leaves',
    intervalDays: 7,
    phiDays: 3,
    isActive: true,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-11-02T00:00:00Z',
    ...over,
  };
}

function guide(over: Partial<TreatmentGuideView> = {}): TreatmentGuideView {
  return {
    id: 'g-1',
    pestId: P1,
    cropId: C1,
    cropName: 'Potato',
    title: 'Blight guide',
    method: 'preventive',
    summary: 'Spray at first sign',
    dosage: '5 mL/L',
    applicationSteps: ['Method: Foliar', 'Repeat after rain'],
    phiDays: null,
    safetyNotes: 'Gloves',
    inputId: IN1,
    growingStage: 'Flowering stage',
    frequency: 'Weekly',
    restrictions: 'No spray at noon',
    isActive: true,
    createdBy: null,
    updatedBy: null,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-11-02T00:00:00Z',
    ...over,
  };
}

function crop(id: string, name: string, isActive = true): CropMasterDto {
  return { id, slug: name.toLowerCase(), name, nameTa: null, categoryId: 'c', botanicalName: null, defaultUnit: 'KG', seasonMonths: null, shelfLifeDays: null, iconKey: null, isActive } as CropMasterDto;
}

describe('list queries and retire / reactivate', () => {
  it('BR-308: includeInactive is sent only when "Include retired" is on', () => {
    expect(pestListQuery(false)).toEqual({ limit: 100 });
    expect(pestListQuery(true)).toEqual({ limit: 100, includeInactive: true });
  });
  it('BR-309: the guide list maps includeInactive the same way', () => {
    expect(guideListQuery(false)).toEqual({ limit: 100 });
    expect(guideListQuery(true)).toEqual({ limit: 100, includeInactive: true });
  });
  it('BR-308 / BR-309: retire sends {isActive:false}, reactivate sends {isActive:true}', () => {
    expect(activeTogglePayload(true)).toEqual({ isActive: false });
    expect(activeTogglePayload(false)).toEqual({ isActive: true });
  });
});

describe('helpers', () => {
  it('formats dates and hides absent ones', () => {
    expect(formatAdminDate('2026-10-09T10:00:00Z')).toBe('9 Oct 2026');
    expect(formatAdminDate(null)).toBe('');
    expect(formatAdminDate('nope')).toBe('');
  });
  it('parses days 0-365, empty is null, anything else invalid', () => {
    expect(parseDays('')).toBeNull();
    expect(parseDays('0')).toBe(0);
    expect(parseDays('365')).toBe(365);
    expect(parseDays('366')).toBeUndefined();
    expect(parseDays('1.5')).toBeUndefined();
    expect(parseDays('-1')).toBeUndefined();
  });
  it('splits ;-joined lists and toggles ids', () => {
    expect(splitList(' a ; ;b ')).toEqual(['a', 'b']);
    expect(toggleId([C1], C2)).toEqual([C1, C2]);
    expect(toggleId([C1, C2], C1)).toEqual([C2]);
  });
  it('offers active crops plus selected retired ones, by name', () => {
    const items = [crop(C2, 'Tomato'), crop(C1, 'Beans', false), crop('x', 'Carrot', false)];
    expect(cropPickerOptions(items, [C1]).map((c) => c.name)).toEqual(['Beans', 'Tomato']);
  });
  it('labels crops from the master, or from the row only while the selection is unchanged', () => {
    const initial = { cropIds: [C1], crops: ['Potato'] };
    expect(selectedCropNames([C1], undefined, initial)).toEqual(['Potato']);
    expect(selectedCropNames([C1, C2], undefined, initial)).toEqual([]);
    expect(selectedCropNames([C2], [crop(C2, 'Tomato')], initial)).toEqual(['Tomato']);
  });
});

describe('pest create (BR-308)', () => {
  it('BR-308: create sends cropIds, never the crop names, never both', () => {
    const v = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest', cropIds: [C1, C2] };
    const body = buildPestCreate(v, { cropsEditable: true });
    expect(body.cropIds).toEqual([C1, C2]);
    expect(body).not.toHaveProperty('crops');
  });
  it('BR-308: without crop master access neither crops nor cropIds is sent', () => {
    const v = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest', cropIds: [C1] };
    const body = buildPestCreate(v, { cropsEditable: false });
    expect(body).not.toHaveProperty('crops');
    expect(body).not.toHaveProperty('cropIds');
  });
  it('omits empty optionals (no invented riskLevel) and maps the new fields', () => {
    const v = {
      ...pestFormFromItem(undefined),
      name: ' Aphid ',
      category: 'Pest',
      symptomsText: 'Curled leaves; Honeydew',
      organicTreatments: ['Neem'],
      intervalDays: '10',
      phiDays: '',
      recommendedTreatment: 'Spray soap',
    };
    expect(buildPestCreate(v, { cropsEditable: true })).toEqual({
      name: 'Aphid',
      category: 'Pest',
      symptoms: ['Curled leaves', 'Honeydew'],
      organicTreatments: ['Neem'],
      prevention: [],
      recommendedTreatment: 'Spray soap',
      intervalDays: 10,
    });
  });
  it('falls back to the description notes for symptoms only when symptoms is empty', () => {
    const v = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest', descriptionNotes: 'Small insects' };
    expect(buildPestCreate(v, { cropsEditable: false }).symptoms).toEqual(['Small insects']);
  });
  it('validates name, category and day fields', () => {
    const base = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest' };
    expect(validatePestForm(base)).toBeNull();
    expect(validatePestForm({ ...base, name: 'A' })).toBe('name');
    expect(validatePestForm({ ...base, category: ' ' })).toBe('category');
    expect(validatePestForm({ ...base, intervalDays: 'x' })).toBe('intervalDays');
    expect(validatePestForm({ ...base, phiDays: '400' })).toBe('phiDays');
  });
});

describe('pest PATCH diff (BR-308)', () => {
  it('BR-308: an untouched form sends nothing', () => {
    const row = pest();
    expect(buildPestPatch(row, pestFormFromItem(row), { cropsEditable: true })).toEqual({});
  });
  it('BR-308: sends only the changed fields', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), name: 'Late Blight (potato)', intervalDays: '10' };
    expect(buildPestPatch(row, v, { cropsEditable: true })).toEqual({ name: 'Late Blight (potato)', intervalDays: 10 });
  });
  it('BR-308: cleared optional fields send null', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), scientificName: '', season: ' ', recommendedTreatment: '', intervalDays: '', phiDays: '' };
    expect(buildPestPatch(row, v, { cropsEditable: true })).toEqual({
      scientificName: null,
      season: null,
      recommendedTreatment: null,
      intervalDays: null,
      phiDays: null,
    });
  });
  it('BR-308: arrays replace, and the crop link goes as cropIds only', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), symptomsText: 'Dark lesions', organicTreatments: [], cropIds: [C2] };
    const body = buildPestPatch(row, v, { cropsEditable: true });
    expect(body).toEqual({ symptoms: ['Dark lesions'], organicTreatments: [], cropIds: [C2] });
    expect(body).not.toHaveProperty('crops');
  });
  it('BR-308: without crop master access the crop link is never sent', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), cropIds: [] };
    expect(buildPestPatch(row, v, { cropsEditable: false })).toEqual({});
  });
  it('a reordered crop selection is not a change; an emptied required field is not sent', () => {
    const row = pest({ cropIds: [C1, C2] });
    const v = { ...pestFormFromItem(row), cropIds: [C2, C1], name: '', category: '', riskLevel: '' };
    expect(buildPestPatch(row, v, { cropsEditable: true })).toEqual({});
  });
});

describe('treatment guide create / PATCH (BR-309)', () => {
  it('starts empty on create (no sample text)', () => {
    const v = guideFormFromView(undefined);
    expect(Object.values(v).every((x) => x === '' || x === null)).toBe(true);
  });
  it('BR-309: create maps inputId, growingStage, frequency and restrictions', () => {
    const v = {
      ...guideFormFromView(undefined),
      title: 'Aphid control',
      guideType: 'Integrated Pest Management',
      instructions: 'Spray soap water',
      inputId: IN1,
      pestId: P1,
      cropId: C1,
      cropName: 'Potato',
      growingStage: 'Flowering stage',
      frequency: 'Every week',
      restrictions: 'Not at noon',
      precautions: 'Gloves',
      applicationMethod: 'Foliar',
      dosage: '5',
      unit: 'mL/L',
    };
    expect(buildGuideCreate(v, { cropsEditable: true })).toEqual({
      title: 'Aphid control',
      method: 'integrated_pest_management',
      summary: 'Spray soap water',
      pestId: P1,
      cropId: C1,
      cropName: 'Potato',
      dosage: '5 mL/L',
      applicationSteps: ['Method: Foliar'],
      safetyNotes: 'Gloves',
      inputId: IN1,
      growingStage: 'Flowering stage',
      frequency: 'Every week',
      restrictions: 'Not at noon',
    });
  });
  it('create without crop master access sends no crop', () => {
    const v = { ...guideFormFromView(undefined), title: 'T1', guideType: 'Curative', instructions: 'Do it', cropId: C1, cropName: 'Potato' };
    const body = buildGuideCreate(v, { cropsEditable: false });
    expect(body).not.toHaveProperty('cropId');
    expect(body).not.toHaveProperty('cropName');
  });
  it('BR-309: an untouched edit form sends nothing', () => {
    const row = guide();
    expect(buildGuidePatch(row, guideFormFromView(row, 'Preventive'), { cropsEditable: true, initialGuideType: 'Preventive' })).toEqual({});
  });
  it('BR-309: PATCH sends only changed fields and null clears inputId, growingStage, frequency, restrictions', () => {
    const row = guide();
    const v = { ...guideFormFromView(row, 'Preventive'), inputId: null, growingStage: '', frequency: '', restrictions: '', title: 'New title' };
    expect(buildGuidePatch(row, v, { cropsEditable: true, initialGuideType: 'Preventive' })).toEqual({
      title: 'New title',
      inputId: null,
      growingStage: null,
      frequency: null,
      restrictions: null,
    });
  });
  it('BR-309: a changed method keeps the other steps; a cleared crop sends cropId and cropName null', () => {
    const row = guide();
    const v = { ...guideFormFromView(row, 'Preventive'), applicationMethod: 'Drench', cropId: null, cropName: null, guideType: 'Curative' };
    expect(buildGuidePatch(row, v, { cropsEditable: true, initialGuideType: 'Preventive' })).toEqual({
      method: 'curative',
      cropId: null,
      cropName: null,
      applicationSteps: ['Method: Drench', 'Repeat after rain'],
    });
  });
  it('maps guide type labels to methods, including the legacy organic label', () => {
    expect(methodFromGuideType('Organic Treatment')).toBe('organic_treatment');
    expect(methodFromGuideType('Input Application')).toBe('organic');
    expect(methodFromGuideType('Chemical')).toBe('chemical');
  });
  it('replaces, adds or drops the Method step', () => {
    expect(replaceMethodStep(['a', 'Method: X', 'b'], 'Y')).toEqual(['a', 'Method: Y', 'b']);
    expect(replaceMethodStep(['a'], 'Y')).toEqual(['Method: Y', 'a']);
    expect(replaceMethodStep(['Method: X', 'a'], '')).toEqual(['a']);
  });
  it('validates title, guide type and instructions', () => {
    const v = { ...guideFormFromView(undefined), title: 'T1', guideType: 'Curative', instructions: 'Do it' };
    expect(validateGuideForm(v)).toBeNull();
    expect(validateGuideForm({ ...v, guideType: '' })).toBe('missing');
  });
});
