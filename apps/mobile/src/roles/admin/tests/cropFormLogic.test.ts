/**
 * The pure parts of the Add / Edit Crop Type form: season mapping, growth
 * stages, required fields and the exact POST / PATCH /admin/crop-master bodies.
 */
import { describe, expect, it, vi } from 'vitest';

const postMock = vi.hoisted(() => vi.fn());
vi.mock('../api/http', () => ({ adminGet: vi.fn(), adminPost: postMock, adminPatch: vi.fn(), adminDelete: vi.fn() }));

import {
  GRADE_OPTIONS,
  STAGE_LIMITS,
  addStage,
  applyPattern,
  attributeOptionsFor,
  buildCreateBody,
  buildUpdateBody,
  cropFormFromSource,
  emptyCropForm,
  canonicalGrades,
  firstMissingRequired,
  growthStagesBody,
  harvestDaysFromText,
  harvestDaysText,
  hasAnyStageDays,
  isSupportedGrade,
  moveStage,
  offeredCategories,
  removeStage,
  renameStage,
  resolveCategoryId,
  seasonLabelFor,
  seasonMonthsFor,
  setStageDays,
  stageRowsFromDto,
  stageRowsFromPattern,
  stageTotal,
  validateStages,
  type CropFormValues,
  type StageRow,
} from '../screens/produce/cropFormLogic';
import { createCropMaster, type CropGrowthPatternDto } from '../api/produce';

const filled = (over: Partial<CropFormValues> = {}): CropFormValues => ({
  ...emptyCropForm(),
  name: 'Carrot',
  categoryId: 'cat-veg',
  scientificName: 'Daucus carota',
  family: 'Apiaceae',
  classification: 'Root Crop',
  variety: 'Nantes',
  season: 'Rabi',
  ...over,
});

describe('season mapping', () => {
  it('maps each label to its months', () => {
    expect(seasonMonthsFor('All Seasons')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(seasonMonthsFor('Kharif')).toEqual([6, 7, 8, 9, 10]);
    expect(seasonMonthsFor('Rabi')).toEqual([11, 12, 1, 2, 3]);
    expect(seasonMonthsFor('Zaid')).toEqual([3, 4, 5, 6]);
  });
  it('maps stored months back to the same label, in any order', () => {
    expect(seasonLabelFor([10, 6, 7, 8, 9])).toBe('Kharif');
    expect(seasonLabelFor([1, 2, 3, 11, 12])).toBe('Rabi');
    expect(seasonLabelFor([3, 4, 5, 6])).toBe('Zaid');
    expect(seasonLabelFor([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])).toBe('All Seasons');
  });
  it('picks the closest label for months that match none exactly, and none for no months', () => {
    // The seeded carrot: 1,2,3,9,10,11,12 overlaps Rabi most.
    expect(seasonLabelFor([1, 2, 3, 9, 10, 11, 12])).toBe('Rabi');
    expect(seasonLabelFor(null)).toBe('');
    expect(seasonLabelFor([])).toBe('');
    expect(seasonLabelFor(undefined)).toBe('');
  });
});

/** A row as the form holds it; the id is client-only, so tests compare everything but it. */
const row = (name: string, days: string, nameTa: string | null = null): StageRow => ({ id: `t-${name}-${days}`, name, nameTa, days });
const shape = (rows: readonly StageRow[]) => rows.map(({ name, nameTa, days }) => ({ name, nameTa, days }));

const ROOT_BULB: CropGrowthPatternDto = {
  key: 'root_bulb',
  name: 'Root & bulb',
  nameTa: null,
  sortOrder: 1,
  // Out of order on purpose: the stages are shown by sortOrder.
  stages: [
    { name: 'Bulb filling', nameTa: null, sortOrder: 3 },
    { name: 'Sowing', nameTa: 'விதைப்பு', sortOrder: 1 },
    { name: 'Establishment', nameTa: null, sortOrder: 2 },
  ],
};

describe('BR-264: growth pattern and the editable stage list', () => {
  it('BR-264a: a pattern fills the stages in order, with the server names and empty days', () => {
    const rows = stageRowsFromPattern(ROOT_BULB);
    expect(shape(rows)).toEqual([
      { name: 'Sowing', nameTa: 'விதைப்பு', days: '' },
      { name: 'Establishment', nameTa: null, days: '' },
      { name: 'Bulb filling', nameTa: null, days: '' },
    ]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(3);
    expect(shape(stageRowsFromPattern({ stages: undefined } as never))).toEqual([]);
  });

  it('BR-264a: applying a pattern replaces the existing rows and records the pattern key', () => {
    const form = { ...emptyCropForm(), stages: [row('Mine', '9'), row('Other', '3')] };
    const next = applyPattern(form, ROOT_BULB);
    expect(shape(next.stages).map((r) => r.name)).toEqual(['Sowing', 'Establishment', 'Bulb filling']);
    expect(next.growthPatternKey).toBe('root_bulb');
    expect(form.stages).toHaveLength(2);
  });

  it('BR-264b: rename keeps the days and clears the now-stale Tamil name', () => {
    const rows = [row('Sowing', '4', 'விதைப்பு'), row('Harvest', '2')];
    const next = renameStage(rows, rows[0]!.id, 'Direct sowing');
    expect(shape(next)[0]).toEqual({ name: 'Direct sowing', nameTa: null, days: '4' });
    expect(next[1]).toBe(rows[1]);
  });

  it('BR-264b: set days keeps digits only', () => {
    const rows = [row('Sowing', '')];
    expect(setStageDays(rows, rows[0]!.id, '1x2')[0]!.days).toBe('12');
  });

  it('BR-264b: remove drops the row', () => {
    const rows = [row('A', '1'), row('B', '2'), row('C', '3')];
    expect(shape(removeStage(rows, rows[1]!.id)).map((r) => r.name)).toEqual(['A', 'C']);
  });

  it('BR-264b: move up / down swaps with the neighbour and is a no-op at the ends', () => {
    const rows = [row('A', '1'), row('B', '2'), row('C', '3')];
    const names = (r: StageRow[]) => r.map((x) => x.name);
    expect(names(moveStage(rows, rows[1]!.id, -1))).toEqual(['B', 'A', 'C']);
    expect(names(moveStage(rows, rows[1]!.id, 1))).toEqual(['A', 'C', 'B']);
    expect(names(moveStage(rows, rows[0]!.id, -1))).toEqual(['A', 'B', 'C']);
    expect(names(moveStage(rows, rows[2]!.id, 1))).toEqual(['A', 'B', 'C']);
    expect(names(moveStage(rows, 'missing', 1))).toEqual(['A', 'B', 'C']);
  });

  it('BR-264b: add appends an empty row with a new id, never past the 20-row contract limit', () => {
    const rows = [row('A', '1')];
    const next = addStage(rows);
    expect(shape(next)).toEqual([{ name: 'A', nameTa: null, days: '1' }, { name: '', nameTa: null, days: '' }]);
    expect(next[1]!.id).not.toBe(rows[0]!.id);
    const full = Array.from({ length: STAGE_LIMITS.maxStages }, (_, i) => row(`S${i}`, '1'));
    expect(addStage(full)).toHaveLength(STAGE_LIMITS.maxStages);
  });

  it('BR-264c: total sums the row days, blanks and junk as 0; hasAnyStageDays sees a typed day', () => {
    expect(stageTotal([row('A', '5'), row('B', ''), row('C', 'x'), row('D', '10')])).toBe(15);
    expect(stageTotal([])).toBe(0);
    expect(hasAnyStageDays([row('A', ''), row('B', '0')])).toBe(false);
    expect(hasAnyStageDays([row('A', ''), row('B', '3')])).toBe(true);
  });

  it('BR-264c: the body keeps the order, drops 0 / blank-day rows, sends the custom shape, nameTa only when set', () => {
    expect(
      growthStagesBody([row('  Sowing ', '2', 'விதைப்பு'), row('', '0'), row('Establishment', ''), row('Bulb filling', '4')]),
    ).toEqual([
      { name: 'Sowing', nameTa: 'விதைப்பு', days: 2 },
      { name: 'Bulb filling', days: 4 },
    ]);
  });

  it('BR-264d: validation returns the first problem as a code', () => {
    expect(validateStages([row('Sowing', '2'), row('', '')])).toBeUndefined();
    expect(validateStages([row('Sowing', '2'), row('  ', '3')])).toBe('stageNameMissing');
    expect(validateStages([row('Sowing', '2'), row(' sowing ', '3')])).toBe('stageNameDuplicate');
    expect(validateStages([row('Fruit  setting', '2'), row('fruit setting', '3')])).toBe('stageNameDuplicate');
    // A dropped (0-day) row is not checked, so a duplicate name there is fine.
    expect(validateStages([row('Sowing', '2'), row('Sowing', '0')])).toBeUndefined();
    expect(validateStages([row('Sowing', String(STAGE_LIMITS.daysMax))])).toBeUndefined();
    expect(validateStages([row('Sowing', String(STAGE_LIMITS.daysMax + 1))])).toBe('stageDaysTooLarge');
    expect(validateStages([row('x'.repeat(STAGE_LIMITS.nameMax), '1')])).toBeUndefined();
    expect(validateStages([row('x'.repeat(STAGE_LIMITS.nameMax + 1), '1')])).toBe('stageNameTooLong');
    const tooMany = Array.from({ length: STAGE_LIMITS.maxStages + 1 }, (_, i) => row(`S${i}`, '1'));
    expect(validateStages(tooMany)).toBe('tooManyStages');
    expect(STAGE_LIMITS).toEqual({ maxStages: 20, nameMax: 80, daysMax: 3650 });
  });

  it('BR-264e: edit prefill reads legacy and custom stages, and tolerates garbage', () => {
    const rows = stageRowsFromDto([
      { stageCode: 'seeding', name: 'Seeding', nameTa: null, days: 10 },
      { stageCode: null, name: 'Bulb filling', nameTa: 'கிழங்கு', days: 20 },
      null,
      { stageCode: 'harvest', days: 5 },
      { name: '', days: 4 },
      { name: 'Bad days', days: 'x' },
    ] as never);
    expect(shape(rows)).toEqual([
      { name: 'Seeding', nameTa: null, days: '10' },
      { name: 'Bulb filling', nameTa: 'கிழங்கு', days: '20' },
      // An older server that sends only the code: the code, made readable.
      { name: 'Harvest', nameTa: null, days: '5' },
    ]);
    expect(stageRowsFromDto(null)).toEqual([]);
    expect(stageRowsFromDto(undefined)).toEqual([]);
    expect(stageRowsFromDto('nope' as never)).toEqual([]);
  });
});

describe('harvest days, supported grades, attribute options', () => {
  it('writes and reads "<n> days"', () => {
    expect(harvestDaysText('90')).toBe('90 days');
    expect(harvestDaysText('')).toBeUndefined();
    expect(harvestDaysText('0')).toBeUndefined();
    expect(harvestDaysFromText('90 days')).toBe('90');
    expect(harvestDaysFromText('90 - 120 days')).toBe('');
    expect(harvestDaysFromText(null)).toBe('');
  });
  it('BR-265: offers exactly the three real grades, in canonical order, and never REJECT or the old text options', () => {
    expect([...GRADE_OPTIONS]).toEqual(['GRADE_1', 'GRADE_2', 'GRADE_3']);
    expect(isSupportedGrade('GRADE_2')).toBe(true);
    for (const bad of ['REJECT', 'Grade (G1)', 'Not Mentions', '', null, 3]) expect(isSupportedGrade(bad), String(bad)).toBe(false);
  });
  it('BR-265: canonicalGrades puts the set in GRADE_1, GRADE_2, GRADE_3 order, drops repeats and unknown values', () => {
    expect(canonicalGrades(['GRADE_3', 'GRADE_1', 'GRADE_2'])).toEqual(['GRADE_1', 'GRADE_2', 'GRADE_3']);
    expect(canonicalGrades(['GRADE_2', 'GRADE_2', 'REJECT', 'Grade (G1)'])).toEqual(['GRADE_2']);
    expect(canonicalGrades(null)).toEqual([]);
    expect(canonicalGrades(undefined)).toEqual([]);
    expect(canonicalGrades('GRADE_1' as never)).toEqual([]);
  });
  it('BR-266: attributeOptionsFor maps each field to its server list, and gives [] while loading or for a malformed list', () => {
    const data = {
      botanicalNames: ['Daucus carota', 'Solanum lycopersicum'],
      families: ['Apiaceae', ' ', 'Apiaceae'],
      classifications: ['Root Crop'],
      varieties: ['Nantes', 7 as never, 'Roma'],
    };
    expect(attributeOptionsFor(data, 'scientificName')).toEqual(['Daucus carota', 'Solanum lycopersicum']);
    expect(attributeOptionsFor(data, 'family')).toEqual(['Apiaceae']);
    expect(attributeOptionsFor(data, 'classification')).toEqual(['Root Crop']);
    expect(attributeOptionsFor(data, 'variety')).toEqual(['Nantes', 'Roma']);
    expect(attributeOptionsFor(undefined, 'family')).toEqual([]);
    expect(attributeOptionsFor({ families: 'Apiaceae' as never }, 'family')).toEqual([]);
  });
});

describe('category: every real catalog category (owner 12/10), never a fixed list', () => {
  // GET /catalog/categories as the seed has it, deliberately out of order: the form sorts by sortOrder, then name.
  const SIX = [
    { id: 'id-dry', slug: 'dry-goods', name: 'Dry Goods', sortOrder: 6 },
    { id: 'id-grain', slug: 'grains', name: 'Grains', sortOrder: 3 },
    { id: 'id-veg', slug: 'vegetables', name: 'Vegetables', sortOrder: 1 },
    { id: 'id-herb', slug: 'herbs-greens', name: 'Herbs & Greens', sortOrder: 5 },
    { id: 'id-fruit', slug: 'fruits', name: 'Fruits', sortOrder: 2 },
    { id: 'id-spice', slug: 'spices', name: 'Spices', sortOrder: 4 },
  ];

  it('offers all six active categories, in sortOrder, each with its own id, slug and name', () => {
    const offered = offeredCategories(SIX);
    expect(offered.map((c) => c.slug)).toEqual(['vegetables', 'fruits', 'grains', 'spices', 'herbs-greens', 'dry-goods']);
    expect(offered.map((c) => c.id)).toEqual(['id-veg', 'id-fruit', 'id-grain', 'id-spice', 'id-herb', 'id-dry']);
    expect(offered.map((c) => c.name)).toEqual(['Vegetables', 'Fruits', 'Grains', 'Spices', 'Herbs & Greens', 'Dry Goods']);
    expect(offered.every((c) => c.inCatalog)).toBe(true);
  });

  it('offers no "Others" (the catalog has none) and adds nothing the catalog does not have', () => {
    const offered = offeredCategories(SIX);
    expect(offered).toHaveLength(6);
    expect(offered.some((c) => c.slug === 'others' || c.name === 'Others')).toBe(false);
    expect(offeredCategories(undefined)).toEqual([]);
    expect(offeredCategories([])).toEqual([]);
  });

  it('a category the server adds later is offered too; equal sortOrder falls back to the name; no sortOrder goes last', () => {
    const offered = offeredCategories([
      { id: 'b', slug: 'pulses', name: 'Pulses', sortOrder: 2 },
      { id: 'n', slug: 'nuts', name: 'Nuts' },
      { id: 'a', slug: 'fruits', name: 'Fruits', sortOrder: 2 },
      { id: 'v', slug: 'vegetables', name: 'Vegetables', sortOrder: 1 },
    ]);
    expect(offered.map((c) => c.id)).toEqual(['v', 'a', 'b', 'n']);
  });

  it('drops malformed and repeated entries without throwing', () => {
    const offered = offeredCategories([
      null as never,
      { id: '', slug: 'x', name: 'X' },
      { id: 'id-veg', slug: 'vegetables', name: 'Vegetables', sortOrder: 1 },
      { id: 'id-veg', slug: 'vegetables', name: 'Vegetables again', sortOrder: 1 },
    ]);
    expect(offered.map((c) => c.name)).toEqual(['Vegetables']);
  });

  it('an edited crop whose category is inactive / missing from the list keeps its current id selectable', () => {
    const offered = offeredCategories(SIX, { id: 'id-retired', name: 'Millets' });
    expect(offered).toHaveLength(7);
    expect(offered[6]).toEqual({ id: 'id-retired', slug: null, name: 'Millets', inCatalog: false });
    expect(resolveCategoryId('id-retired', offered)).toBe('id-retired');
    // Its name may be unknown (the list that named it no longer has it): the screen then shows a generic label.
    expect(offeredCategories(SIX, { id: 'id-retired', name: undefined })[6]!.name).toBe('');
    // While the list loads, the kept category is the only choice, so an edit can still save.
    expect(offeredCategories(undefined, { id: 'id-retired', name: 'Millets' }).map((c) => c.id)).toEqual(['id-retired']);
  });

  it('a kept category that IS in the list is not repeated', () => {
    expect(offeredCategories(SIX, { id: 'id-dry', name: 'Dry Goods' }).filter((c) => c.id === 'id-dry')).toHaveLength(1);
  });

  it('resolves only an id the field offers', () => {
    const offered = offeredCategories(SIX);
    expect(resolveCategoryId('id-grain', offered)).toBe('id-grain');
    expect(resolveCategoryId('id-unknown', offered)).toBeUndefined();
    expect(resolveCategoryId(undefined, offered)).toBeUndefined();
  });

  it('selecting Grains puts its catalog id in the create body (shape unchanged: categoryId uuid)', () => {
    const offered = offeredCategories(SIX);
    const form = filled({ categoryId: 'id-grain' });
    const id = resolveCategoryId(form.categoryId, offered)!;
    expect(buildCreateBody(form, id)).toMatchObject({ name: 'Carrot', categoryId: 'id-grain' });
  });

  it('edit of a Dry Goods crop preselects Dry Goods; PATCH sends categoryId only when it changed', () => {
    const original = cropFormFromSource({ name: 'Dried figs', tamilName: null, categoryId: 'id-dry' });
    expect(original.categoryId).toBe('id-dry');
    expect(buildUpdateBody({ ...original }, original, 'id-dry', 'id-dry')).toEqual({});
    expect(buildUpdateBody({ ...original, categoryId: 'id-fruit' }, original, 'id-fruit', 'id-dry')).toEqual({ categoryId: 'id-fruit' });
  });
});

describe('required fields', () => {
  it('create needs every * field, top to bottom', () => {
    expect(firstMissingRequired(emptyCropForm(), false, undefined)).toBe('name');
    // BR-257k: no Crop Code step between the name and the category any more.
    expect(firstMissingRequired({ ...emptyCropForm(), name: 'A' }, false, undefined)).toBe('category');
    expect(firstMissingRequired(filled({ scientificName: '' }), true, undefined)).toBe('scientificName');
    expect(firstMissingRequired(filled({ season: '' }), true, undefined)).toBe('season');
    expect(firstMissingRequired(filled(), true, undefined)).toBeUndefined();
  });
  it('edit lets a field that was already empty stay empty but not be blanked', () => {
    const legacy = filled({ family: '', classification: '', variety: '', season: '', scientificName: '' });
    expect(firstMissingRequired(legacy, true, legacy)).toBeUndefined();
    expect(firstMissingRequired(filled({ family: '' }), true, filled())).toBe('family');
    expect(firstMissingRequired(filled({ name: ' ' }), true, filled())).toBe('name');
  });
});

describe('request bodies', () => {
  it('create sends the contract body, leaving blanks out', () => {
    expect(
      buildCreateBody(
        filled({ localName: 'கேரட்', harvestDays: '90', grades: ['GRADE_3', 'GRADE_1'], zones: ['Ooty'], soils: ['Loam'], description: 'd' }),
        'cat',
      ),
    ).toEqual({
      name: 'Carrot',
      nameTa: 'கேரட்',
      categoryId: 'cat',
      botanicalName: 'Daucus carota',
      seasonMonths: [11, 12, 1, 2, 3],
      durationDays: '90 days',
      // Canonical order whatever order the chips were picked in; the deprecated gradeSystem text is never sent.
      supportedGrades: ['GRADE_1', 'GRADE_3'],
      description: 'd',
      family: 'Apiaceae',
      classification: 'Root Crop',
      variety: 'Nantes',
      suitableZones: ['Ooty'],
      suitableSoils: ['Loam'],
    });
    expect(buildCreateBody(filled(), 'cat')).not.toHaveProperty('growthStages');
    // No grades picked: the field is left out, not sent as [].
    expect(buildCreateBody(filled(), 'cat')).not.toHaveProperty('supportedGrades');
  });

  it('BR-265: the form has no notes, and neither the create nor the update body ever carries notes or gradeSystem', () => {
    expect(emptyCropForm()).not.toHaveProperty('notes');
    const create = buildCreateBody(filled({ grades: ['GRADE_1'] }), 'cat');
    expect(create).not.toHaveProperty('notes');
    expect(create).not.toHaveProperty('gradeSystem');
    const original = cropFormFromSource(source);
    expect(original).not.toHaveProperty('notes');
    const update = buildUpdateBody({ ...original, name: 'T2', grades: [] }, original, 'c1', 'c1');
    expect(update).toEqual({ name: 'T2', supportedGrades: [] });
    expect(update).not.toHaveProperty('notes');
    expect(update).not.toHaveProperty('gradeSystem');
  });

  it('BR-257k: the form has no code, and the create body has no slug (the server derives it from the name)', () => {
    expect(emptyCropForm()).not.toHaveProperty('code');
    expect(buildCreateBody(filled(), 'cat')).not.toHaveProperty('slug');
    expect(buildCreateBody(filled({ name: 'தக்காளி' }), 'cat')).not.toHaveProperty('slug');
  });

  it('BR-257k: the API wrapper omits the slug when none is given and still passes an explicit one', async () => {
    postMock.mockReset();
    postMock.mockResolvedValue({});
    await createCropMaster({ name: 'n', categoryId: 'c' });
    expect(postMock).toHaveBeenLastCalledWith('/admin/crop-master', { name: 'n', categoryId: 'c' });
    await createCropMaster({ slug: 'explicit', name: 'n', categoryId: 'c' });
    expect(postMock).toHaveBeenLastCalledWith('/admin/crop-master', { slug: 'explicit', name: 'n', categoryId: 'c' });
  });

  it('the API wrapper sends the new fields and drops empty values', async () => {
    postMock.mockResolvedValue({});
    await createCropMaster({
      slug: 's',
      name: 'n',
      categoryId: 'c',
      nameTa: '',
      family: '',
      variety: 'V',
      supportedGrades: ['GRADE_1', 'GRADE_2'],
      suitableZones: [],
      suitableSoils: ['Loam'],
      // BR-264: the app sends the custom stage shape now.
      growthStages: [{ name: 'Seeding', days: 3 }],
    });
    expect(postMock).toHaveBeenCalledWith('/admin/crop-master', {
      slug: 's',
      name: 'n',
      categoryId: 'c',
      variety: 'V',
      supportedGrades: ['GRADE_1', 'GRADE_2'],
      suitableSoils: ['Loam'],
      growthStages: [{ name: 'Seeding', days: 3 }],
    });
  });

  it('BR-265: the API wrapper drops an empty supportedGrades and never forwards the deprecated gradeSystem', async () => {
    postMock.mockReset();
    postMock.mockResolvedValue({});
    await createCropMaster({ name: 'n', categoryId: 'c', supportedGrades: [], gradeSystem: 'Grade (G1)' } as never);
    expect(postMock).toHaveBeenLastCalledWith('/admin/crop-master', { name: 'n', categoryId: 'c' });
  });

  it('BR-264f: the API wrapper passes growthPatternKey through and drops an empty one', async () => {
    postMock.mockReset();
    postMock.mockResolvedValue({});
    await createCropMaster({ name: 'n', categoryId: 'c', growthPatternKey: 'root_bulb', growthStages: [{ name: 'Sowing', nameTa: 'விதைப்பு', days: 2 }] });
    expect(postMock).toHaveBeenLastCalledWith('/admin/crop-master', {
      name: 'n',
      categoryId: 'c',
      growthPatternKey: 'root_bulb',
      growthStages: [{ name: 'Sowing', nameTa: 'விதைப்பு', days: 2 }],
    });
    await createCropMaster({ name: 'n', categoryId: 'c', growthPatternKey: '' });
    expect(postMock).toHaveBeenLastCalledWith('/admin/crop-master', { name: 'n', categoryId: 'c' });
  });

  it('BR-264f: create sends the stages (custom shape) and the picked pattern key', () => {
    const form = filled({ growthPatternKey: 'root_bulb', stages: [row('Sowing', '2', 'விதைப்பு'), row('Establishment', ''), row('Mine', '7')] });
    expect(buildCreateBody(form, 'cat')).toMatchObject({
      growthPatternKey: 'root_bulb',
      growthStages: [
        { name: 'Sowing', nameTa: 'விதைப்பு', days: 2 },
        { name: 'Mine', days: 7 },
      ],
    });
    const blank = buildCreateBody(filled({ growthPatternKey: null, stages: [row('Sowing', '')] }), 'cat');
    expect(blank).not.toHaveProperty('growthStages');
    expect(blank).not.toHaveProperty('growthPatternKey');
  });

  const source = {
    name: 'Tomato',
    tamilName: 'தக்காளி',
    categoryId: 'c1',
    master: {
      id: 'x',
      slug: 'tomato',
      name: 'Tomato',
      nameTa: 'தக்காளி',
      categoryId: 'c1',
      botanicalName: 'Solanum lycopersicum',
      defaultUnit: 'kg',
      seasonMonths: [11, 12, 1, 2, 3],
      shelfLifeDays: null,
      iconKey: null,
      isActive: true,
      durationDays: '90 days',
      // A legacy row still carries the old text; the form reads only supportedGrades.
      gradeSystem: 'Grade (G1)',
      supportedGrades: ['GRADE_1'] as ('GRADE_1' | 'GRADE_2' | 'GRADE_3')[],
      notes: 'Stake the plants',
      family: 'Solanaceae',
      growthStages: [{ stageCode: 'seeding' as const, name: 'Seeding', nameTa: null, days: 5 }],
    },
  };

  it('BR-264e: an unchanged legacy template round-trips: no growthStages in the PATCH', () => {
    const legacy = {
      ...source,
      master: {
        ...source.master,
        growthPatternKey: null,
        growthStages: [
          { stageCode: 'seeding' as const, name: 'Seeding', nameTa: null, days: 10 },
          { stageCode: 'harvest' as const, name: 'Harvest', nameTa: null, days: 4 },
        ],
      },
    };
    const original = cropFormFromSource(legacy);
    expect(shape(original.stages)).toEqual([
      { name: 'Seeding', nameTa: null, days: '10' },
      { name: 'Harvest', nameTa: null, days: '4' },
    ]);
    expect(buildUpdateBody({ ...original }, original, 'c1', 'c1')).toEqual({});
    // A fresh form built from the same crop (new row ids) is still unchanged.
    expect(buildUpdateBody(cropFormFromSource(legacy), original, 'c1', 'c1')).toEqual({});
  });

  it('BR-264f: edit sends the whole new list when a stage changed, and the pattern key only when it changed', () => {
    const original = cropFormFromSource({ ...source, master: { ...source.master, growthPatternKey: 'standard' } });
    expect(original.growthPatternKey).toBe('standard');
    const renamed = renameStage(original.stages, original.stages[0]!.id, 'Direct sowing');
    expect(buildUpdateBody({ ...original, stages: renamed }, original, 'c1', 'c1')).toEqual({
      growthStages: [{ name: 'Direct sowing', days: 5 }],
    });
    const repatterned = applyPattern(original, ROOT_BULB);
    expect(buildUpdateBody(repatterned, original, 'c1', 'c1')).toEqual({ growthPatternKey: 'root_bulb', growthStages: [] });
    expect(buildUpdateBody({ ...original, growthPatternKey: null }, original, 'c1', 'c1')).toEqual({ growthPatternKey: null });
  });

  it('BR-257k: the edit form has no code, and no update body ever carries a slug or a code', () => {
    const original = cropFormFromSource(source);
    expect(original).not.toHaveProperty('code');
    const body = buildUpdateBody({ ...original, name: 'T2', family: '' }, original, 'c2', 'c1');
    expect(body).not.toHaveProperty('slug');
    expect(body).not.toHaveProperty('code');
  });

  it('edit with nothing changed gives an empty body', () => {
    const original = cropFormFromSource(source);
    expect(buildUpdateBody({ ...original }, original, 'c1', 'c1')).toEqual({});
  });

  it('BR-265: edit loads the stored supportedGrades (not the legacy gradeSystem text), canonical order', () => {
    expect(cropFormFromSource(source).grades).toEqual(['GRADE_1']);
    const unordered = { ...source, master: { ...source.master, supportedGrades: ['GRADE_3', 'GRADE_1', 'REJECT'] as never } };
    expect(cropFormFromSource(unordered).grades).toEqual(['GRADE_1', 'GRADE_3']);
    const legacyOnly = { ...source, master: { ...source.master, supportedGrades: undefined } };
    expect(cropFormFromSource(legacyOnly).grades).toEqual([]);
  });

  it('BR-265: edit sends supportedGrades (the whole set, canonical order) only when the set changed', () => {
    const original = cropFormFromSource(source);
    expect(buildUpdateBody({ ...original, grades: ['GRADE_3', 'GRADE_1'] }, original, 'c1', 'c1')).toEqual({
      supportedGrades: ['GRADE_1', 'GRADE_3'],
    });
    // Same set picked again in another order: nothing changed.
    const two = cropFormFromSource({ ...source, master: { ...source.master, supportedGrades: ['GRADE_1', 'GRADE_2'] } });
    expect(buildUpdateBody({ ...two, grades: ['GRADE_2', 'GRADE_1'] }, two, 'c1', 'c1')).toEqual({});
    // Removing every grade clears the set with [] (not null: the contract replaces the set).
    expect(buildUpdateBody({ ...original, grades: [] }, original, 'c1', 'c1')).toEqual({ supportedGrades: [] });
  });

  it('edit gives only what changed; cleared text is null; clearing all stages is []', () => {
    const original = cropFormFromSource(source);
    const body = buildUpdateBody(
      { ...original, family: '', harvestDays: '', stages: stageRowsFromDto([]), season: 'Zaid' },
      original,
      'c2',
      'c1',
    );
    expect(body).toEqual({
      categoryId: 'c2',
      family: null,
      durationDays: null,
      seasonMonths: [3, 4, 5, 6],
      growthStages: [],
    });
  });

  it('a stored season that is not one of the four is not rewritten unless the admin changes it', () => {
    const original = cropFormFromSource({ ...source, master: { ...source.master, seasonMonths: [1, 2, 3, 9, 10, 11, 12] } });
    expect(original.season).toBe('Rabi');
    expect(buildUpdateBody({ ...original, name: 'T2' }, original, 'c1', 'c1')).toEqual({ name: 'T2' });
  });

  it('cropFormFromSource tolerates a source with no master at all', () => {
    const f = cropFormFromSource({ ...source, master: undefined });
    expect(f.family).toBe('');
    expect(f.zones).toEqual([]);
    expect(f.season).toBe('');
    expect(stageTotal(f.stages)).toBe(0);
  });
});
