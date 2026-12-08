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

/** In-stock first; within each group the server's order is kept (a new array, input untouched). */
export function sortInStockFirst<T extends Pick<Product, 'availability'>>(items: readonly T[]): T[] {
  return [...items.filter((p) => !isRestockingSoon(p)), ...items.filter((p) => isRestockingSoon(p))];
}
