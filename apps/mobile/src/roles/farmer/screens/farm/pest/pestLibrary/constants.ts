/**
 * Crop filter. The options are the farmer's own GROWING crops (distinct crop
 * names, from cropItems.ts) plus "All crops" -- never a list of the app's own.
 * A crop's name is sent as the API's `crop` query param (the library matches
 * it case-insensitively against its crops array). `ALL_CROPS` is the "no
 * filter" sentinel.
 */
export const ALL_CROPS = 'All crops';

/** Distinct crop names (ignoring case and surrounding spaces), in first-seen order. */
export function cropFilterNames(crops: readonly { name: string }[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const crop of crops) {
    const name = crop.name.trim();
    const key = name.toLocaleLowerCase();
    if (name === '' || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

export const SKELETON_COUNT = 3;
export const SKELETON_CARD_HEIGHT = 110;
export const SKELETON_ANALYTICS_HEIGHT = 100;
export const SKELETON_FULL_WIDTH = '100%';
