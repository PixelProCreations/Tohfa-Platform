/**
 * BR-250: what the customer app may do with a catalog Product. The server lists active admin crops
 * with no stock as `availability: RESTOCKING_SOON` (no grade, no price, 0 kg). The cart API refuses
 * them anyway (a hidden button is not a permission); these helpers keep the UI from offering the
 * purchase in the first place. Pure: no React, testable in plain Node.
 */
import type { Money } from '@tohfa/shared-types';
import type { Product, SellableGrade } from '../api/catalog';
import { qtyToGrams } from './money';

type AvailabilityFields = Pick<
  Product,
  'availability' | 'grade' | 'pricePerKg' | 'availableQty' | 'isComingSoon' | 'isUnsalable'
>;

export function isRestockingSoon(p: Pick<Product, 'availability'> | null | undefined): boolean {
  return p?.availability === 'RESTOCKING_SOON';
}

/** True only for an in-stock product with a grade, a price and stock that is not flagged off-sale. */
export function isPurchasable<T extends AvailabilityFields>(
  p: T | null | undefined,
): p is T & { grade: SellableGrade; pricePerKg: Money } {
  if (!p || isRestockingSoon(p)) return false;
  if (p.grade === null || p.pricePerKg === null) return false;
  if (p.isComingSoon || p.isUnsalable) return false;
  return (qtyToGrams(p.availableQty) ?? 0) > 0;
}

/** i18n key of the availability badge, or null when no badge is shown. */
export function availabilityLabelKey(p: Pick<Product, 'availability'> | null | undefined): 'catalog.card.restockingSoon' | null {
  return isRestockingSoon(p) ? 'catalog.card.restockingSoon' : null;
}

export interface ProductCardVisual {
  /** default = white card; highlight = the green coming-tomorrow card; greyed = off-sale / gone. */
  tone: 'default' | 'highlight' | 'greyed';
  /** i18n key of the centred pill over the photo, or null for no pill. */
  badgeKey: 'catalog.card.restockingSoon' | 'catalog.card.comingTomorrow' | null;
  /** False for a restocking-soon crop (BR-250: no price is quoted without stock) and for a missing product. */
  showPrice: boolean;
  dimImage: boolean;
}

/**
 * How the shared ProductCard draws a product. A restocking-soon crop deliberately reuses the
 * coming-tomorrow look (green card, photo, green pill) rather than a greyed tile: it is a crop
 * the customer should look forward to, not a dead row. It still never shows a price, and
 * purchasability is decided by `isPurchasable`, not by this.
 */
export function productCardVisual(
  p: Pick<Product, 'availability' | 'isComingSoon' | 'isUnsalable' | 'comingTomorrow'> | null | undefined,
): ProductCardVisual {
  if (!p) return { tone: 'greyed', badgeKey: null, showPrice: false, dimImage: true };
  const restockingKey = availabilityLabelKey(p);
  if (restockingKey !== null) return { tone: 'highlight', badgeKey: restockingKey, showPrice: false, dimImage: false };
  const badgeKey = p.comingTomorrow ? 'catalog.card.comingTomorrow' : null;
  if (p.isComingSoon || p.isUnsalable) return { tone: 'greyed', badgeKey, showPrice: true, dimImage: true };
  return { tone: badgeKey ? 'highlight' : 'default', badgeKey, showPrice: true, dimImage: false };
}

/** In-stock first; within each group the server's order is kept (a new array, input untouched). */
export function sortInStockFirst<T extends Pick<Product, 'availability'>>(items: readonly T[]): T[] {
  return [...items.filter((p) => !isRestockingSoon(p)), ...items.filter((p) => isRestockingSoon(p))];
}
