/**
 * BR-308 / BR-309: pure payload decisions for the admin Pest Library and Treatment Guide screens.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CropOption, PestLibraryItem, TreatmentGuideView } from '../src/app/features/inputs-pest/inputs-pest.types';
import {
  activeTogglePayload,
  buildGuideCreate,
  buildGuidePatch,
  buildPestCreate,
  buildPestPatch,
  cropPickerOptions,
  filterGuides,
  filterPests,
  formatAdminDate,
  guideFormFromView,
  guideHistoryLines,
  guideListQuery,
  guideTypeLabel,
  methodFromGuideType,
  parseDays,
  pestFormFromItem,
  pestHistoryLines,
  pestListQuery,
  pickTreatments,
  replaceMethodStep,
  selectedCropNames,
  splitList,
  toGuideCard,
  toPestCard,
  toggleId,
  validateGuideForm,
  validatePestForm,
} from '../src/app/features/inputs-pest/inputs-pest-library.logic';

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

function crop(id: string, name: string, isActive = true): CropOption {
  return { id, name, isActive };
}

describe('list queries and retire / reactivate', () => {
  it('BR-308: includeInactive is sent only when "Include retired" is on', () => {
    assert.deepEqual(pestListQuery(false), { limit: 100 });
    assert.deepEqual(pestListQuery(true), { limit: 100, includeInactive: true });
  });
  it('BR-309: the guide list maps includeInactive the same way', () => {
    assert.deepEqual(guideListQuery(false), { limit: 100 });
    assert.deepEqual(guideListQuery(true), { limit: 100, includeInactive: true });
  });
  it('BR-308 / BR-309: retire sends {isActive:false}, reactivate sends {isActive:true}', () => {
    assert.deepEqual(activeTogglePayload(true), { isActive: false });
    assert.deepEqual(activeTogglePayload(false), { isActive: true });
  });
});

describe('helpers', () => {
  it('formats dates and hides absent ones', () => {
    assert.equal(formatAdminDate('2026-10-09T10:00:00Z'), '9 Oct 2026');
    assert.equal(formatAdminDate(null), '');
    assert.equal(formatAdminDate('nope'), '');
  });
  it('parses days 0-365, empty is null, anything else invalid', () => {
    assert.equal(parseDays(''), null);
    assert.equal(parseDays('0'), 0);
    assert.equal(parseDays('365'), 365);
    assert.equal(parseDays('366'), undefined);
    assert.equal(parseDays('1.5'), undefined);
    assert.equal(parseDays('-1'), undefined);
  });
  it('splits ;-joined lists and toggles ids', () => {
    assert.deepEqual(splitList(' a ; ;b '), ['a', 'b']);
    assert.deepEqual(toggleId([C1], C2), [C1, C2]);
    assert.deepEqual(toggleId([C1, C2], C1), [C2]);
  });
  it('offers active crops plus selected retired ones, by name', () => {
    const items = [crop(C2, 'Tomato'), crop(C1, 'Beans', false), crop('x', 'Carrot', false)];
    assert.deepEqual(cropPickerOptions(items, [C1]).map((c) => c.name), ['Beans', 'Tomato']);
  });
  it('labels crops from the master, or from the row only while the selection is unchanged', () => {
    const initial = { cropIds: [C1], crops: ['Potato'] };
    assert.deepEqual(selectedCropNames([C1], undefined, initial), ['Potato']);
    assert.deepEqual(selectedCropNames([C1, C2], undefined, initial), []);
    assert.deepEqual(selectedCropNames([C2], [crop(C2, 'Tomato')], initial), ['Tomato']);
  });
});

describe('pest create (BR-308)', () => {
  it('BR-308: create sends cropIds, never the crop names, never both', () => {
    const v = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest', cropIds: [C1, C2] };
    const body = buildPestCreate(v, { cropsEditable: true });
    assert.deepEqual(body.cropIds, [C1, C2]);
    assert.equal('crops' in body, false);
  });
  it('BR-308: without crop master access neither crops nor cropIds is sent', () => {
    const v = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest', cropIds: [C1] };
    const body = buildPestCreate(v, { cropsEditable: false });
    assert.equal('crops' in body, false);
    assert.equal('cropIds' in body, false);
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
    assert.deepEqual(buildPestCreate(v, { cropsEditable: true }), {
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
    assert.deepEqual(buildPestCreate(v, { cropsEditable: false }).symptoms, ['Small insects']);
  });
  it('validates name, category and day fields', () => {
    const base = { ...pestFormFromItem(undefined), name: 'Aphid', category: 'Pest' };
    assert.equal(validatePestForm(base), null);
    assert.equal(validatePestForm({ ...base, name: 'A' }), 'name');
    assert.equal(validatePestForm({ ...base, category: ' ' }), 'category');
    assert.equal(validatePestForm({ ...base, intervalDays: 'x' }), 'intervalDays');
    assert.equal(validatePestForm({ ...base, phiDays: '400' }), 'phiDays');
  });
});

describe('pest PATCH diff (BR-308)', () => {
  it('BR-308: an untouched form sends nothing', () => {
    const row = pest();
    assert.deepEqual(buildPestPatch(row, pestFormFromItem(row), { cropsEditable: true }), {});
  });
  it('BR-308: sends only the changed fields', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), name: 'Late Blight (potato)', intervalDays: '10' };
    assert.deepEqual(buildPestPatch(row, v, { cropsEditable: true }), { name: 'Late Blight (potato)', intervalDays: 10 });
  });
  it('BR-308: cleared optional fields send null', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), scientificName: '', season: ' ', recommendedTreatment: '', intervalDays: '', phiDays: '' };
    assert.deepEqual(buildPestPatch(row, v, { cropsEditable: true }), {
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
    assert.deepEqual(body, { symptoms: ['Dark lesions'], organicTreatments: [], cropIds: [C2] });
    assert.equal('crops' in body, false);
  });
  it('BR-308: without crop master access the crop link is never sent', () => {
    const row = pest();
    const v = { ...pestFormFromItem(row), cropIds: [] };
    assert.deepEqual(buildPestPatch(row, v, { cropsEditable: false }), {});
  });
  it('a reordered crop selection is not a change; an emptied required field is not sent', () => {
    const row = pest({ cropIds: [C1, C2] });
    const v = { ...pestFormFromItem(row), cropIds: [C2, C1], name: '', category: '', riskLevel: '' };
    assert.deepEqual(buildPestPatch(row, v, { cropsEditable: true }), {});
  });
});

describe('treatment guide create / PATCH (BR-309)', () => {
  it('starts empty on create (no sample text)', () => {
    const v = guideFormFromView(undefined);
    assert.equal(Object.values(v).every((x) => x === '' || x === null), true);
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
    assert.deepEqual(buildGuideCreate(v, { cropsEditable: true }), {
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
    assert.equal('cropId' in body, false);
    assert.equal('cropName' in body, false);
  });
  it('BR-309: an untouched edit form sends nothing', () => {
    const row = guide();
    assert.deepEqual(buildGuidePatch(row, guideFormFromView(row, 'Preventive'), { cropsEditable: true, initialGuideType: 'Preventive' }), {});
  });
  it('BR-309: PATCH sends only changed fields and null clears inputId, growingStage, frequency, restrictions', () => {
    const row = guide();
    const v = { ...guideFormFromView(row, 'Preventive'), inputId: null, growingStage: '', frequency: '', restrictions: '', title: 'New title' };
    assert.deepEqual(buildGuidePatch(row, v, { cropsEditable: true, initialGuideType: 'Preventive' }), {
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
    assert.deepEqual(buildGuidePatch(row, v, { cropsEditable: true, initialGuideType: 'Preventive' }), {
      method: 'curative',
      cropId: null,
      cropName: null,
      applicationSteps: ['Method: Drench', 'Repeat after rain'],
    });
  });
  it('maps guide type labels to methods, including the legacy organic label', () => {
    assert.equal(methodFromGuideType('Organic Treatment'), 'organic_treatment');
    assert.equal(methodFromGuideType('Input Application'), 'organic');
    assert.equal(methodFromGuideType('Chemical'), 'chemical');
  });
  it('replaces, adds or drops the Method step', () => {
    assert.deepEqual(replaceMethodStep(['a', 'Method: X', 'b'], 'Y'), ['a', 'Method: Y', 'b']);
    assert.deepEqual(replaceMethodStep(['a'], 'Y'), ['Method: Y', 'a']);
    assert.deepEqual(replaceMethodStep(['Method: X', 'a'], ''), ['a']);
  });
  it('validates title, guide type and instructions', () => {
    const v = { ...guideFormFromView(undefined), title: 'T1', guideType: 'Curative', instructions: 'Do it' };
    assert.equal(validateGuideForm(v), null);
    assert.equal(validateGuideForm({ ...v, guideType: '' }), 'missing');
  });
});

describe('BR-308: the linked organic treatment picker', () => {
  it('a pick replaces the list, None clears it, and the saved list survives being picked again', () => {
    assert.deepEqual(pickTreatments('Neem oil', ['Copper spray']), ['Neem oil']);
    assert.deepEqual(pickTreatments('', ['Copper spray']), []);
    assert.deepEqual(pickTreatments('Copper spray, Neem oil', ['Copper spray', 'Neem oil']), ['Copper spray', 'Neem oil']);
  });
});

describe('PHI and guide text limits', () => {
  it('BR-309: a guide body never carries phiDays (mobile has no such field)', () => {
    const v = { ...guideFormFromView(undefined), title: 'T1', guideType: 'Curative', instructions: 'Do it' };
    assert.equal('phiDays' in buildGuideCreate(v, { cropsEditable: true }), false);
    const row = guide({ phiDays: 7 });
    const patch = buildGuidePatch(row, { ...guideFormFromView(row, 'Preventive'), title: 'Other' }, { cropsEditable: true, initialGuideType: 'Preventive' });
    assert.deepEqual(patch, { title: 'Other' });
  });
  it('BR-309: title needs 2 characters and instructions 3', () => {
    const v = { ...guideFormFromView(undefined), title: 'T1', guideType: 'Curative', instructions: 'abc' };
    assert.equal(validateGuideForm(v), null);
    assert.equal(validateGuideForm({ ...v, title: ' T ' }), 'missing');
    assert.equal(validateGuideForm({ ...v, instructions: 'ab ' }), 'missing');
  });
});

describe('pest cards', () => {
  it('BR-308: an active entry is Published, a retired one Retired; the meta line leaves out what is absent', () => {
    const card = toPestCard(pest());
    assert.equal(card.status, 'Published');
    assert.equal(card.badge, 'Published');
    assert.equal(card.metaLine, 'Disease · Potato · Risk: Monsoon · Updated 2 Nov 2026');
    const retired = toPestCard(pest({ isActive: false, crops: [], season: null }));
    assert.equal(retired.badge, 'Retired');
    assert.equal(retired.metaLine, 'Disease · Updated 2 Nov 2026');
  });
  it('searches name, scientific name, crops and category, and filters by status', () => {
    const cards = [toPestCard(pest()), toPestCard(pest({ id: 'p2', name: 'Aphid', scientificName: null, category: 'Pest', crops: ['Carrot'], isActive: false }))];
    assert.deepEqual(filterPests(cards, ' INFESTANS ', 'All').map((c) => c.id), ['pest-1']);
    assert.deepEqual(filterPests(cards, 'carrot', 'All').map((c) => c.id), ['p2']);
    assert.deepEqual(filterPests(cards, '', 'Published').map((c) => c.id), ['pest-1']);
    assert.deepEqual(filterPests(cards, '', 'Draft'), []);
  });
  it('history lists only real values', () => {
    assert.deepEqual(pestHistoryLines(pest()), ['Record ID: pest-1', 'Created on 1 Oct 2026', 'Last updated on 2 Nov 2026']);
    assert.deepEqual(pestHistoryLines(pest({ createdAt: '', updatedAt: 'nope' })), ['Record ID: pest-1']);
  });
});

describe('guide cards', () => {
  const names = (id: string): string => (id === P1 ? 'Late blight' : 'other');
  it('BR-309: labels the method, names the linked pest and says All crops when none is set', () => {
    const card = toGuideCard(guide(), names);
    assert.equal(card.guideType, 'Preventive');
    assert.equal(card.metaLine, 'Preventive · Linked: Late blight · Crops: Potato');
    assert.equal(card.badge, 'Published');
    assert.equal(toGuideCard(guide({ pestId: null, cropName: null, method: 'integrated_pest_management' }), names).metaLine, 'Integrated Pest Management · Crops: All crops');
    assert.equal(guideTypeLabel('biological'), 'Biological');
    assert.equal(guideTypeLabel('organic'), 'Input Application');
  });
  it('BR-309: a retired guide counts as Draft for the filter and shows Retired', () => {
    const cards = [toGuideCard(guide(), names), toGuideCard(guide({ id: 'g-2', isActive: false }), names)];
    assert.equal(cards[1]!.badge, 'Retired');
    assert.deepEqual(filterGuides(cards, '', 'Draft').map((c) => c.id), ['g-2']);
    assert.deepEqual(filterGuides(cards, 'late bl', 'Published').map((c) => c.id), ['g-1']);
  });
  it('version history never invents a version', () => {
    assert.deepEqual(guideHistoryLines(toGuideCard(guide(), names)), ['Blight guide', '', 'Current: Published', 'Created on 1 Oct 2026', 'Last updated on 2 Nov 2026']);
  });
});
