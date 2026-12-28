/**
 * BR-274: the code of a LIVESTOCK_SPECIES option an admin creates. BR-306 uses the same
 * derivation for INPUT_PURPOSE (what crop_inputs.purpose stores), with its own fallback base.
 *
 * The code is what livestock_animals.species stores, so it must be stable: it is derived once
 * from the name at create time and never changes (a rename changes the display name only). The
 * admin never types it. Same idea as crops/cropSlug.ts, in UPPER_SNAKE (the format of the five
 * seeded codes) with an `_2`, `_3` suffix instead of `-2`, so every code stays UPPER_SNAKE.
 *
 * Pure functions, no I/O: the service asks the repo which codes are taken.
 */

/** catalog_options.code is at most 40 characters; leave room for "_<n>" up to 5 digits. */
const BASE_MAX = 34;

/** A name with no Latin letter or digit (a Tamil-only name) has nothing to derive from. */
export const FALLBACK_SPECIES_CODE = 'SPECIES';

/**
 * `fallback` is the base for a name with nothing to derive from, and the prefix of one that starts
 * with a digit; each coded kind passes its own (CODED_KIND_FALLBACK) so a purpose never reads
 * "SPECIES".
 */
export function deriveSpeciesCodeBase(name: string, fallback: string = FALLBACK_SPECIES_CODE): string {
  let base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (base === '') return fallback;
  // A code must start with a letter (catalog_options_code_format_chk).
  if (!/^[A-Z]/.test(base)) base = `${fallback}_${base}`;
  return base.slice(0, BASE_MAX).replace(/_+$/g, '');
}

/** `base` if free, otherwise the first free `base_2`, `base_3` ... */
export function pickFreeSpeciesCode(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}_${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
