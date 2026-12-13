/**
 * BR-290 fixtures: the dev `crop_master` table as of 2026-12-10 (brief 19,
 * "Dev data in crop_master"), shaped as GET /farmers/me/crop-master items.
 * Not a test file itself; the BR-290 tests import it.
 *
 * `isPerennial` is true for the 9 `perennial_tree` crops. Leek and Rajma have
 * no picture (imageUrl null), as in the dev data.
 */
import type { CropMasterResponse } from '../api/crops';

type Row = [name: string, category: string, months: number[], days: number, perennial?: boolean];

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const ROWS: Row[] = [
  ['Beans', 'vegetables', [3, 4, 5, 6, 9, 10], 70],
  ['Beetroot', 'vegetables', [1, 2, 3, 9, 10, 11, 12], 120],
  ['Broccoli', 'vegetables', [1, 2, 11, 12], 100],
  ['Cabbage', 'vegetables', [1, 2, 3, 10, 11, 12], 150],
  ['Carrot', 'vegetables', [1, 2, 3, 9, 10, 11, 12], 110],
  ['Cauliflower', 'vegetables', [1, 2, 10, 11, 12], 120],
  ['Celery', 'vegetables', [1, 2, 3, 11, 12], 115],
  ['Garlic', 'vegetables', [3, 4, 5, 11, 12], 120],
  ['Leek', 'vegetables', [1, 2, 11, 12], 120],
  ['Lettuce', 'vegetables', [1, 2, 3, 10, 11, 12], 80],
  ['Peas', 'vegetables', [1, 2, 3, 11, 12], 75],
  ['Potato', 'vegetables', [1, 2, 6, 7, 8, 12], 110],
  ['Radish', 'vegetables', [1, 2, 3, 10, 11, 12], 45],
  ['Spinach', 'vegetables', [1, 2, 3, 10, 11, 12], 45],
  ['Avocado', 'fruits', [8, 9, 10, 11], 210, true],
  ['Banana', 'fruits', ALL, 410],
  ['Orange', 'fruits', [11, 12, 1, 2], 225, true],
  ['Passion Fruit', 'fruits', [6, 7, 8, 9, 10], 75, true],
  ['Peach', 'fruits', [4, 5, 6], 120, true],
  ['Pear', 'fruits', [6, 7, 8], 120, true],
  ['Plum', 'fruits', [4, 5, 6], 120, true],
  ['Strawberry', 'fruits', [1, 2, 3, 11, 12], 90],
  ['Finger Millet', 'grains', [9, 10, 11], 105],
  ['Rajma', 'grains', [9, 10, 11], 100],
  ['Black Pepper', 'spices', [11, 12, 1, 2], 210, true],
  ['Cardamom', 'spices', [8, 9, 10, 11], 180, true],
  ['Coriander', 'herbs-greens', [1, 2, 3, 4, 10, 11, 12], 35],
  ['Mint', 'herbs-greens', [3, 4, 5, 6, 7, 8, 9], 150],
  ['Coffee', 'dry-goods', [11, 12, 1, 2], 210, true],
  ['Tea', 'dry-goods', ALL, 60],
];

const CATEGORY_NAMES: Record<string, string> = {
  vegetables: 'Vegetables',
  fruits: 'Fruits',
  grains: 'Grains',
  spices: 'Spices',
  'herbs-greens': 'Herbs & Greens',
  'dry-goods': 'Dry Goods',
};

/** A stable id per crop name: `crop-beans`, `crop-finger-millet`, ... */
export function cropId(name: string): string {
  return `crop-${name.toLowerCase().replace(/\s+/g, '-')}`;
}

export const DEV_CROP_MASTER: CropMasterResponse[] = ROWS.map(([name, category, months, days, perennial]) => ({
  id: cropId(name),
  slug: cropId(name).slice('crop-'.length),
  name,
  nameTa: name === 'Beans' ? 'பீன்ஸ்' : null,
  categoryId: `cat-${category}`,
  botanicalName: null,
  defaultUnit: 'kg',
  seasonMonths: months,
  shelfLifeDays: null,
  iconKey: null,
  isActive: true,
  imageUrl: name === 'Leek' || name === 'Rajma' ? null : `https://img.test/${cropId(name)}.png`,
  categorySlug: category,
  categoryName: CATEGORY_NAMES[category] ?? null,
  durationDays: `${days} days`,
  isPerennial: perennial === true,
}));

/** One crop-master item by name; throws for a typo so a test cannot silently pass. */
export function devCrop(name: string): CropMasterResponse {
  const crop = DEV_CROP_MASTER.find((c) => c.name === name);
  if (crop === undefined) throw new Error(`no dev crop ${name}`);
  return crop;
}
