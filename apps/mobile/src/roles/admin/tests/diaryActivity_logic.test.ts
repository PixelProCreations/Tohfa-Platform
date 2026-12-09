/**
 * BR-256 (admin view of the farm diary taxonomy): the pure decisions behind the
 * Crop Data "Diary activity" tab. Plain Node, no React.
 */
import { describe, expect, it } from 'vitest';
import type { DiaryCategoryWithSubsDto } from '../api/produce';
import { diaryKpis, diaryRows } from '../screens/produce/produceLogic';

const CATEGORIES: DiaryCategoryWithSubsDto[] = [
  {
    key: 'land_preparation',
    name: 'Land Preparation',
    nameTa: 'நில தயாரிப்பு',
    iconKey: 'plow',
    sortOrder: 10,
    isActive: true,
    subActivities: [
      { key: 'land_preparation.ploughing', categoryKey: 'land_preparation', name: 'Ploughing/Tilling', nameTa: 'உழவு', sortOrder: 1, isActive: true },
      { key: 'land_preparation.bunding', categoryKey: 'land_preparation', name: 'Bunding/Land leveling', nameTa: null, sortOrder: 2, isActive: false },
    ],
  },
  { key: 'sowing', name: 'Sowing / Planting', nameTa: null, iconKey: null, sortOrder: 20, isActive: true, subActivities: [] },
  { key: 'old_type', name: 'Old Type', nameTa: null, iconKey: null, sortOrder: 30, isActive: false, subActivities: [
    { key: 'old_type.x', categoryKey: 'old_type', name: 'X', nameTa: null, sortOrder: 1, isActive: false },
  ] },
];

describe('BR-256: diaryKpis', () => {
  it('counts categories, active categories, sub-activities and retired (inactive) categories', () => {
    expect(diaryKpis(CATEGORIES)).toEqual({ total: 3, active: 2, subActivities: 3, retired: 1 });
  });

  it('is zero for an empty list and undefined (not zero) before the list has loaded', () => {
    expect(diaryKpis([])).toEqual({ total: 0, active: 0, subActivities: 0, retired: 0 });
    expect(diaryKpis(undefined)).toBeUndefined();
  });

  it('survives a category with no subActivities and no isActive', () => {
    expect(diaryKpis([{ key: 'a', name: 'A' }])).toEqual({ total: 1, active: 0, subActivities: 0, retired: 1 });
  });
});

describe('BR-256: diaryRows', () => {
  it('keeps the server order and lists every category with all its sub-activities, inactive included', () => {
    const rows = diaryRows(CATEGORIES, 'en', '');
    expect(rows.map((r) => r.key)).toEqual(['land_preparation', 'sowing', 'old_type']);
    expect(rows[0]!.subActivities.map((s) => [s.name, s.isActive])).toEqual([
      ['Ploughing/Tilling', true],
      ['Bunding/Land leveling', false],
    ]);
    expect(rows[0]!.subCount).toBe(2);
    expect(rows[1]!.subCount).toBe(0);
    expect(rows[2]!.isActive).toBe(false);
  });

  it('shows the Tamil name when the app is in Tamil and one exists, else the English name', () => {
    const rows = diaryRows(CATEGORIES, 'ta', '');
    expect(rows[0]!.name).toBe('நில தயாரிப்பு');
    expect(rows[0]!.subActivities.map((s) => s.name)).toEqual(['உழவு', 'Bunding/Land leveling']);
    expect(rows[1]!.name).toBe('Sowing / Planting');
    expect(diaryRows(CATEGORIES, 'en', '')[0]!.name).toBe('Land Preparation');
  });

  it('search matches the category name, its key, or any sub-activity name', () => {
    expect(diaryRows(CATEGORIES, 'en', 'sowing').map((r) => r.key)).toEqual(['sowing']);
    expect(diaryRows(CATEGORIES, 'en', 'ploughing').map((r) => r.key)).toEqual(['land_preparation']);
    expect(diaryRows(CATEGORIES, 'en', 'old_type').map((r) => r.key)).toEqual(['old_type']);
    expect(diaryRows(CATEGORIES, 'en', 'zzz')).toEqual([]);
  });

  it('a response missing optional fields does not crash: name falls back to key, subActivities to none', () => {
    const rows = diaryRows(
      [{ key: 'bare' } as DiaryCategoryWithSubsDto, { key: 'x', name: 'X', subActivities: [{ key: 'x.y' }] }],
      'ta',
      '',
    );
    expect(rows[0]).toMatchObject({ key: 'bare', name: 'bare', subCount: 0, isActive: false, subActivities: [] });
    expect(rows[1]!.subActivities).toEqual([{ key: 'x.y', name: 'x.y', isActive: false }]);
  });

  it('skips an entry with no key and treats undefined input as empty', () => {
    expect(diaryRows([{ name: 'No key' } as DiaryCategoryWithSubsDto], 'en', '')).toEqual([]);
    expect(diaryRows(undefined, 'en', '')).toEqual([]);
  });
});
