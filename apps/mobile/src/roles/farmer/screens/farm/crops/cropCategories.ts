import { en, t, type TranslationKey } from '../../../../../i18n/farmer';

/**
 * BR-263 item 10: the crop TYPE's category (Vegetables, Fruits, ...) on the farmer crop lists.
 *
 * The server sends `categorySlug` / `categoryName` (`categories.slug` / `.name`) on the crop-master
 * picker, every farm crop and the Create Listing growable crops. This module is the ONE place that
 * turns those into chip options, labels and a filter, so the New Crop picker, Active Crops and
 * Create Listing step 1 group crops the same way.
 */

/** Anything that carries a crop category; both fields optional so an older server reads as "none". */
export interface CategorizedCrop {
  categorySlug?: string | null | undefined;
  categoryName?: string | null | undefined;
}

/** One chip: `key` is the category slug, or UNCATEGORISED_KEY for crops without a category. */
export interface CropCategoryOption {
  key: string;
  label: string;
}

/**
 * The key of the "Other" chip (crops with no category). Not a valid slug (slugs are lowercase
 * letters, digits and dashes), so it can never collide with a real category.
 */
export const UNCATEGORISED_KEY = ':uncategorised';

/** The owner's chip order for the known categories; any other category follows alphabetically. */
export const CROP_CATEGORY_ORDER: readonly string[] = [
  'vegetables',
  'fruits',
  'spices',
  'herbs-greens',
  'grains',
  'dry-goods',
];

/** The farmer catalogue key for a category slug, when the catalogue has one. */
function catalogueKeyFor(slug: string): TranslationKey | null {
  const key = `farmer.cropCategory.${slug}`;
  return Object.prototype.hasOwnProperty.call(en, key) ? (key as TranslationKey) : null;
}

function slugOf(crop: CategorizedCrop): string | null {
  const slug = crop.categorySlug ?? null;
  return slug === null || slug.length === 0 ? null : slug;
}

/**
 * The display label of a crop's category, in the current language: the catalogue label for a
 * known slug, else the server's `categoryName`, else the slug itself. Null when the crop has no
 * category at all (rows then show no category line).
 */
export function cropCategoryLabel(crop: CategorizedCrop): string | null {
  const slug = slugOf(crop);
  if (slug !== null) {
    const key = catalogueKeyFor(slug);
    if (key !== null) return t(key);
  }
  const name = crop.categoryName ?? null;
  if (name !== null && name.length > 0) return name;
  return slug;
}

function keyOf(crop: CategorizedCrop): string {
  return slugOf(crop) ?? UNCATEGORISED_KEY;
}

/**
 * The categories present among `crops`, in chip order: the known categories in the owner's order,
 * then any other category alphabetically by label, then "Other" (only when some crop has no
 * category). "All" is not included; the chip row adds it.
 */
export function deriveCropCategories(crops: readonly CategorizedCrop[]): CropCategoryOption[] {
  const labels = new Map<string, string>();
  for (const crop of crops) {
    const key = keyOf(crop);
    if (labels.has(key)) continue;
    labels.set(key, key === UNCATEGORISED_KEY ? t('farmer.cropCategory.other') : (cropCategoryLabel(crop) ?? key));
  }

  const known = CROP_CATEGORY_ORDER.filter((slug) => labels.has(slug));
  const others = [...labels.keys()]
    .filter((key) => key !== UNCATEGORISED_KEY && !CROP_CATEGORY_ORDER.includes(key))
    .sort((a, b) => labels.get(a)!.localeCompare(labels.get(b)!));
  const ordered = [...known, ...others];
  if (labels.has(UNCATEGORISED_KEY)) ordered.push(UNCATEGORISED_KEY);
  return ordered.map((key) => ({ key, label: labels.get(key)! }));
}

/** The crops in category `selected`; `null` ("All") returns every crop. Returns a new array. */
export function filterByCropCategory<T extends CategorizedCrop>(crops: readonly T[], selected: string | null): T[] {
  if (selected === null) return [...crops];
  return crops.filter((crop) => keyOf(crop) === selected);
}

/**
 * The selection to keep after the crop list changes: the same category if it is still present,
 * else "All", so a filter never leaves the farmer staring at an empty list after a reload.
 */
export function keepCategorySelection(options: readonly CropCategoryOption[], selected: string | null): string | null {
  return selected !== null && options.some((o) => o.key === selected) ? selected : null;
}
