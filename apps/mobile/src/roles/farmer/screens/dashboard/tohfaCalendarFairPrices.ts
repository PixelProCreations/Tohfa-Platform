import { isMoney, parseMoney, type Money } from '@tohfa/shared-types';
import { SELLABLE_GRADES, type FairPriceCeiling, type Grade } from '../../api/listings';
import type { CategorizedCrop } from '../farm/crops/cropCategories';
import { cropDisplayName, type CalendarCrop, type OwnPlanting } from './tohfaCalendarLogic';

/**
 * BR-07 / BR-08 (owner request 2026-12-16): the "Fair prices" list on the TOHFA
 * Calendar and the price history on the crop detail. Pure functions over what
 * the server returned: a crop without a well-formed ceiling shows no figure
 * (never a stand-in number), and money stays a string end to end.
 */

export interface FairPriceGrade {
  grade: Grade;
  price: Money;
}

/**
 * A row carries the crop master's category (slug + server name) so the section can chip-filter it:
 * a priced crop the master lacks has none (the FairPrice schema carries no category), so it falls
 * under "Other" rather than getting a made-up one.
 */
export interface FairPriceRow extends CategorizedCrop {
  cropId: string;
  name: string;
  /** The crop-master entry, or null for a ceiling whose crop the master list no longer has (not tappable). */
  crop: CalendarCrop | null;
  imageUrl: string | null;
  /** The farmer has this crop GROWING now: these rows come first. */
  growing: boolean;
  /** Sellable grades with a ceiling in force, GRADE_1 first. Empty: "Price not set yet". */
  grades: FairPriceGrade[];
  /** The newest `effectiveFrom` among the shown grades: when the price last changed. */
  updatedOn: string | null;
}

/** BR-07: one row per crop: the master list plus any priced crop the master lacks; growing crops first, then A-Z (kept inside any one category by filtering this list in order). */
export function buildFairPriceRows(input: {
  crops: readonly CalendarCrop[];
  plantings: readonly OwnPlanting[];
  ceilings: readonly FairPriceCeiling[];
  locale: string;
}): FairPriceRow[] {
  const growingIds = new Set(input.plantings.filter((p) => p.status === 'GROWING').map((p) => p.cropMasterId));
  const byCrop = new Map<string, FairPriceCeiling[]>();
  for (const c of input.ceilings) byCrop.set(c.cropId, [...(byCrop.get(c.cropId) ?? []), c]);

  const toRow = (
    cropId: string,
    name: string,
    crop: CalendarCrop | null,
    imageUrl: string | null,
  ): FairPriceRow => {
    const own = byCrop.get(cropId) ?? [];
    const grades: FairPriceGrade[] = [];
    let updatedOn: string | null = null;
    for (const grade of SELLABLE_GRADES) {
      const hit = own.find((i) => i.grade === grade && isMoney(i.ceilingPrice));
      if (hit === undefined) continue;
      grades.push({ grade, price: parseMoney(hit.ceilingPrice) });
      if (updatedOn === null || hit.effectiveFrom > updatedOn) updatedOn = hit.effectiveFrom;
    }
    return {
      cropId,
      name,
      crop,
      imageUrl,
      categorySlug: crop?.categorySlug ?? null,
      categoryName: crop?.categoryName ?? null,
      growing: growingIds.has(cropId),
      grades,
      updatedOn,
    };
  };

  const masterIds = new Set(input.crops.map((c) => c.id));
  const rows: FairPriceRow[] = input.crops.map((c) =>
    toRow(c.id, cropDisplayName(c, input.locale), c, c.imageUrl),
  );
  for (const [cropId, own] of byCrop) {
    if (masterIds.has(cropId)) continue;
    const named = own.find((i) => i.cropName);
    if (named?.cropName === undefined) continue; // cannot name it: not shown
    rows.push(toRow(cropId, named.cropName, null, own.find((i) => i.imageUrl)?.imageUrl ?? null));
  }

  return rows.sort((a, b) => Number(b.growing) - Number(a.growing) || a.name.localeCompare(b.name));
}

export interface PriceWindow {
  id: string;
  from: string;
  /** Last day in force, or null while the window is open. */
  to: string | null;
  price: Money;
}
export interface PriceHistoryGroup {
  grade: Grade;
  windows: PriceWindow[];
}

/** BR-08: how many of the newest windows of each grade the crop detail lists (a display choice, not a threshold). */
export const HISTORY_WINDOWS_PER_GRADE = 5;

/** BR-08: history windows per sellable grade, newest first, well-formed prices only. */
export function priceHistoryGroups(items: readonly FairPriceCeiling[], cropId: string): PriceHistoryGroup[] {
  const groups: PriceHistoryGroup[] = [];
  for (const grade of SELLABLE_GRADES) {
    const windows = items
      .filter((i) => i.cropId === cropId && i.grade === grade && isMoney(i.ceilingPrice))
      .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : a.effectiveFrom > b.effectiveFrom ? -1 : 0))
      .slice(0, HISTORY_WINDOWS_PER_GRADE)
      .map((i) => ({ id: i.id, from: i.effectiveFrom, to: i.effectiveTo ?? null, price: parseMoney(i.ceilingPrice) }));
    if (windows.length > 0) groups.push({ grade, windows });
  }
  return groups;
}
