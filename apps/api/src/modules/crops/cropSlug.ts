/**
 * BR-257k: the slug of a crop created without one.
 *
 * The admin crop form has no "Crop Code" field any more: the display code (CRP-nnn) is generated
 * by the repo, and the slug is only an internal identifier (it keys the seeded categories' crops,
 * the listing joins and the old API clients). It is derived from the name so nobody has to type it.
 *
 * Pure functions, no I/O: the service asks the repo which slugs are taken and calls `pickFreeSlug`.
 */

/** crop_master.slug is at most 80 characters (crops.schema.ts); leave room for "-<n>" up to 9 digits. */
const BASE_MAX = 70;

/**
 * Not "crp": that would look like the CRP-nnn display code and be mistaken for it. A name with no
 * Latin letter or digit (a Tamil-only name) has nothing to derive from, so it gets this prefix.
 */
export const FALLBACK_SLUG_BASE = 'crop';

/** Lowercase letters, digits and "-" (the slug rule), diacritics folded, other runs collapsed to one "-". */
export function deriveCropSlugBase(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, BASE_MAX)
    .replace(/-+$/g, '');
  return base === '' ? FALLBACK_SLUG_BASE : base;
}

/** `base` if free, otherwise the first free `base-2`, `base-3` ... */
export function pickFreeSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
