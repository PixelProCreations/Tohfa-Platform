/**
 * GET /fair-prices (+ GET /retail-prices) -> the overview screen's cards.
 * Pure (no React), so plain-Node vitest can cover it.
 *
 * One card per ceiling in force. The retail price for the same crop and grade
 * is joined on (cropId, grade). The API sends no category, no purchase price
 * and no review status, so those never get a demo value: category shows the
 * dash and the badge is derived only from the retail-vs-ceiling comparison
 * (integer paise, via compareToCeiling; display only, BR-09 is the server's).
 */
import type { PricingGrade } from '../../../api/pricing';
import { compareToCeiling } from '../../../api/pricingMappers';
import type { FairPriceRowView, RetailPriceRowView } from '../../../api/pricingTypes';
import { formatAdminDay } from '../../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import { gradeLabel } from '../ceiling/pricingLogic';
import { differenceText, moneyText } from '../retail/retailPricingLogic';
import type { PricingRecordItem } from './MarketPricingOverviewScreen';

function pairKey(cropId: string, grade: PricingGrade): string {
  return `${cropId}:${grade}`;
}

function badgeFor(retail: RetailPriceRowView | undefined, ceiling: FairPriceRowView): PricingRecordItem['badge'] {
  if (retail === undefined || retail.retailPrice === null) return 'No retail price';
  const comparison = compareToCeiling(retail.retailPrice, ceiling.ceilingPrice);
  return comparison?.position === 'above' ? 'Over ceiling' : 'Compliant';
}

export function toPricingRecords(
  ceilings: readonly FairPriceRowView[],
  retailRows: readonly RetailPriceRowView[],
): PricingRecordItem[] {
  const retailByPair = new Map<string, RetailPriceRowView>();
  for (const row of retailRows) retailByPair.set(pairKey(row.cropId, row.grade), row);

  return ceilings.map((ceiling) => {
    const retail = retailByPair.get(pairKey(ceiling.cropId, ceiling.grade));
    const comparison = compareToCeiling(retail?.retailPrice ?? null, ceiling.ceilingPrice);
    const updated = formatAdminDay(retail?.effectiveFrom ?? ceiling.effectiveFrom);
    return {
      id: ceiling.id,
      product: ceiling.cropName ?? ADMIN_NO_VALUE,
      grade: gradeLabel(ceiling.grade),
      category: ceiling.category?.name ?? retail?.category?.name ?? ADMIN_NO_VALUE,
      badge: badgeFor(retail, ceiling),
      ceiling: moneyText(ceiling.ceilingPrice),
      retailPrice: moneyText(retail?.retailPrice ?? null),
      difference: differenceText(comparison),
      updatedAt: updated === '' ? ADMIN_NO_VALUE : updated,
      ...(retail !== undefined ? { retailRow: retail } : {}),
    };
  });
}
