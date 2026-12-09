/**
 * The pure parts of the Add / Edit Crop Type form: season mapping, growth
 * stages, required fields and the exact POST / PATCH /admin/crop-master bodies.
 */
import { describe, expect, it, vi } from 'vitest';

const postMock = vi.hoisted(() => vi.fn());
vi.mock('../api/http', () => ({ adminGet: vi.fn(), adminPost: postMock, adminPatch: vi.fn(), adminDelete: vi.fn() }));

import {
  STAGE_LIMITS,
  addStage,
  applyPattern,
  buildCreateBody,
  buildUpdateBody,
  cropFormFromSource,
  emptyCropForm,
  firstMissingRequired,
  gradeChipsFromText,
  gradeSystemFromChips,
  growthStagesBody,
  harvestDaysFromText,
  harvestDaysText,
  hasAnyStageDays,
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
  category: 'Vegetable',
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

describe('harvest days, grades', () => {
  it('writes and reads "<n> days"', () => {
    expect(harvestDaysText('90')).toBe('90 days');
    expect(harvestDaysText('')).toBeUndefined();
    expect(harvestDaysText('0')).toBeUndefined();
    expect(harvestDaysFromText('90 days')).toBe('90');
    expect(harvestDaysFromText('90 - 120 days')).toBe('');
    expect(harvestDaysFromText(null)).toBe('');
  });
  it('joins and splits grades with ", "', () => {
    expect(gradeSystemFromChips(['Grade (G1)', ' Grade (G2) '])).toBe('Grade (G1), Grade (G2)');
    expect(gradeChipsFromText('Grade (G1), Grade (G2)')).toEqual(['Grade (G1)', 'Grade (G2)']);
    expect(gradeChipsFromText(null)).toEqual([]);
  });
});

describe('category', () => {
  const cat = [
    { id: '1', slug: 'vegetables' },
    { id: '2', slug: 'fruits' },
  ];
  it('offers Others only when the catalog has it', () => {
    expect(offeredCategories(cat)).toEqual(['Vegetable', 'Fruit', 'Spice']);
    expect(offeredCategories([...cat, { id: '9', slug: 'others' }])).toEqual(['Vegetable', 'Fruit', 'Spice', 'Others']);
    expect(offeredCategories(undefined)).toEqual(['Vegetable', 'Fruit', 'Spice']);
  });
  it('resolves to a catalog id, or the fallback when none is chosen', () => {
    expect(resolveCategoryId('Fruit', cat, 'x')).toBe('2');
    expect(resolveCategoryId('Spice', cat, 'x')).toBeUndefined();
    expect(resolveCategoryId(undefined, cat, 'x')).toBe('x');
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
        filled({ localName: 'கேரட்', harvestDays: '90', grades: ['Grade (G1)'], zones: ['Ooty'], soils: ['Loam'], notes: ' n ', description: 'd' }),
        'cat',
      ),
    ).toEqual({
      name: 'Carrot',
      nameTa: 'கேரட்',
      categoryId: 'cat',
      botanicalName: 'Daucus carota',
      seasonMonths: [11, 12, 1, 2, 3],
      durationDays: '90 days',
      gradeSystem: 'Grade (G1)',
      description: 'd',
      family: 'Apiaceae',
      classification: 'Root Crop',
      variety: 'Nantes',
      suitableZones: ['Ooty'],
      suitableSoils: ['Loam'],
      notes: 'n',
    });
    expect(buildCreateBody(filled(), 'cat')).not.toHaveProperty('growthStages');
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
      suitableSoils: ['Loam'],
      growthStages: [{ name: 'Seeding', days: 3 }],
    });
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
    category: 'Vegetable' as const,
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
      gradeSystem: 'Grade (G1)',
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
