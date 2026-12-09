/**
 * BR-261 (app side): a RESTOCKING_SOON product is shown with a "Restocking soon" label, after the
 * in-stock items, and can never be added to the cart. Pure helpers, plain Node.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Money } from '@tohfa/shared-types';
import type { Product } from '../api/catalog';
import {
  availabilityLabelKey,
  isPurchasable,
  isRestockingSoon,
  productCardVisual,
  sortInStockFirst,
} from '../utils/productAvailability';
import en from '../../../i18n/customer.en.json';
import ta from '../../../i18n/customer.ta.json';
import commerceEn from '../../../i18n/customer.commerce.en.json';
import commerceTa from '../../../i18n/customer.commerce.ta.json';

function product(over: Partial<Product> = {}): Product {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    name: 'Carrot',
    categoryId: '30000000-0000-4000-8000-000000000001',
    grade: 'GRADE_1',
    pricePerKg: '69.00' as Money,
    availability: 'IN_STOCK',
    availableQty: '12.000',
    unit: 'kg',
    photos: [],
    certificationBadges: [],
    warehouseIds: [],
    tasteNotes: null,
    shelfLifeDays: null,
    harvestSeason: null,
    originRegion: null,
    farmingType: null,
    packSize: null,
    packUnit: null,
    compareAtPrice: null,
    discountPercent: null,
    isComingSoon: false,
    comingTomorrow: false,
    isUnsalable: false,
    ratingAverage: null,
    ratingCount: 0,
    ...over,
  };
}

const restocking = (name: string): Product =>
  product({ name, availability: 'RESTOCKING_SOON', grade: null, pricePerKg: null, availableQty: '0.000' });

describe('BR-261: restocking-soon products in the customer app', () => {
  it('BR-261f: an in-stock product with stock is purchasable', () => {
    expect(isPurchasable(product())).toBe(true);
    expect(isRestockingSoon(product())).toBe(false);
    expect(availabilityLabelKey(product())).toBeNull();
  });

  it('BR-261f: a RESTOCKING_SOON product is never purchasable and carries the restocking label', () => {
    const p = restocking('Beans');
    expect(isRestockingSoon(p)).toBe(true);
    expect(isPurchasable(p)).toBe(false);
    expect(availabilityLabelKey(p)).toBe('catalog.card.restockingSoon');
  });

  it('BR-261f: even a malformed RESTOCKING_SOON row with a price and stock stays unpurchasable', () => {
    expect(isPurchasable(product({ availability: 'RESTOCKING_SOON' }))).toBe(false);
  });

  it('BR-261f: coming-soon, unsalable, zero-stock, missing grade/price and null are not purchasable', () => {
    expect(isPurchasable(product({ isComingSoon: true }))).toBe(false);
    expect(isPurchasable(product({ isUnsalable: true }))).toBe(false);
    expect(isPurchasable(product({ availableQty: '0.000' }))).toBe(false);
    expect(isPurchasable(product({ grade: null }))).toBe(false);
    expect(isPurchasable(product({ pricePerKg: null }))).toBe(false);
    expect(isPurchasable(null)).toBe(false);
  });

  it('BR-261f: sort puts IN_STOCK first and keeps the server order within each group', () => {
    const list = [restocking('Avocado'), product({ name: 'Leek' }), restocking('Beans'), product({ name: 'Carrot' })];
    expect(sortInStockFirst(list).map((p) => p.name)).toEqual(['Leek', 'Carrot', 'Avocado', 'Beans']);
    expect(list.map((p) => p.name)).toEqual(['Avocado', 'Leek', 'Beans', 'Carrot']);
  });

  it('BR-261f: a restocking card keeps the greyed look with the restocking pill, no price and a dimmed photo', () => {
    const v = productCardVisual(restocking('Beans'));
    expect(v).toEqual({ tone: 'greyed', badgeKey: 'catalog.card.restockingSoon', showPrice: false, dimImage: true });
    // Real coming-tomorrow items keep the highlight card look.
    expect(productCardVisual(product({ comingTomorrow: true }))).toEqual({
      tone: 'highlight',
      badgeKey: 'catalog.card.comingTomorrow',
      showPrice: true,
      dimImage: false,
    });
  });

  it('BR-261f: a restocking card never shows a price even if a malformed row carries one', () => {
    expect(productCardVisual(product({ availability: 'RESTOCKING_SOON' })).showPrice).toBe(false);
  });

  it('BR-261f: in-stock, off-sale and missing products keep their existing card look', () => {
    expect(productCardVisual(product())).toEqual({ tone: 'default', badgeKey: null, showPrice: true, dimImage: false });
    expect(productCardVisual(product({ isUnsalable: true }))).toEqual({ tone: 'greyed', badgeKey: null, showPrice: true, dimImage: true });
    expect(productCardVisual(product({ isComingSoon: true, comingTomorrow: true }))).toEqual({
      tone: 'greyed',
      badgeKey: 'catalog.card.comingTomorrow',
      showPrice: true,
      dimImage: true,
    });
    expect(productCardVisual(null)).toEqual({ tone: 'greyed', badgeKey: null, showPrice: false, dimImage: true });
  });

  it('BR-261f: the restocking strings exist in English ("Restocking soon") and Tamil ("விரைவில் மீண்டும் கிடைக்கும்")', () => {
    expect((en as Record<string, string>)['catalog.card.restockingSoon']).toBe('Restocking soon');
    expect((ta as Record<string, string>)['catalog.card.restockingSoon']).toBe('விரைவில் மீண்டும் கிடைக்கும்');
    expect((en as Record<string, string>)['catalog.card.restockingSoon']).not.toBe('Coming tomorrow');
    for (const k of ['customer.product.detail.restockingSoon', 'customer.product.detail.restockingSoonBody']) {
      expect((commerceEn as Record<string, string>)[k]).toBeTruthy();
      expect((commerceTa as Record<string, string>)[k]).toBeTruthy();
      expect((commerceTa as Record<string, string>)[k]).not.toBe((commerceEn as Record<string, string>)[k]);
    }
  });

  it('BR-261f: ProductCard renders restocking label once without a lone /kg and dims/greys the tile', () => {
    const cardSrc = fs.readFileSync(path.resolve(__dirname, '../components/ProductCard.tsx'), 'utf8');
    // No lone /kg row when !visual.showPrice
    expect(cardSrc).not.toMatch(/!visual\.showPrice[\s\S]*?catalog\.card\.perKg[\s\S]*?: product \?/);
    // Pill uses restockingBadge grey styling when badgeKey is restockingSoon
    expect(cardSrc).toContain('styles.restockingBadge');
    // Unavailable / restocking text is not duplicated in the bottom price row
    expect(cardSrc.match(/t\(visual\.badgeKey\)/g)?.length ?? 0).toBe(1);
  });

  it('BR-261f: ProductDetailScreen pill uses neutral restocking styling + design tokens and dimmed hero image', () => {
    const detailSrc = fs.readFileSync(path.resolve(__dirname, '../screens/ProductDetailScreen.tsx'), 'utf8');
    const restockBlock = detailSrc.match(/restockingHeroPill:\s*\{[\s\S]*?\}/)?.[0] ?? '';
    expect(restockBlock).not.toContain('greenDark');
    expect(restockBlock).toContain('customerSpacing');
    expect(restockBlock).toContain('customerRadius');
    expect(detailSrc).toMatch(/isRestockingSoon\(product\)[\s\S]*?heroImageGreyed/);
  });
});
