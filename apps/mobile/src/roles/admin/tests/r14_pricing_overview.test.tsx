/**
 * Review 23 Dec 2026, A2: the pricing overview offers Edit Retail Price only
 * with pricing.retail_price.set, hands the chosen crop to View Breakdown, and
 * its filter button really filters.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, type ReactTestRenderer } from 'react-test-renderer';

vi.mock('react-native', async () => (await import('./r14_mocks')).rnMock());
vi.mock('react-native-svg', async () => (await import('./r14_mocks')).svgMock());
vi.mock('@tohfa/mobile-ui', async () => (await import('./r14_mocks')).uiMock());
const http = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../../shell/api/client', async (orig) => ({ ...(await orig<object>()), request: http.request }));
vi.mock('../screens/pricing/home/MarketPricingHomeScreen', () => ({
  MarketPricingHomeScreen: (p: { onNavigateOverview: () => void }) => React.createElement('View', { testID: 'home', onPress: p.onNavigateOverview }),
}));

import { makeCan } from '../permissions/can';
import { t } from '../i18n';
import { PricingFlow } from '../screens/pricing/PricingFlow';
import { allText, byId, flush, mount } from './w1_harness';

const VIEW = ['pricing.fair_price.view', 'pricing.retail_price.view'];
const fair = (id: string, cropName: string, grade: string) => ({
  id, cropId: `crop-${id}`, cropName, category: null, grade, ceilingPrice: '60.00', frequency: 'WEEKLY',
  effectiveFrom: '2026-12-01', effectiveTo: null, setBy: 'u', createdAt: '2026-12-01T00:00:00Z',
});
const retail = { id: 'r1', cropId: 'crop-a', cropName: 'Carrot', category: null, grade: 'GRADE_1', price: '55.00', ceilingPrice: '60.00', markupPct: null, effectiveFrom: '2026-12-02', effectiveTo: null, setBy: 'u', createdAt: '2026-12-02T00:00:00Z' };
const page = (items: unknown[]) => ({ items, page: { nextCursor: null, hasMore: false } });

async function press(tree: ReactTestRenderer, id: string, n = 0) {
  const node = byId(tree, id)[n];
  expect(node, id).toBeDefined();
  await act(async () => (node!.props.onPress as () => void)());
  await flush();
}

beforeEach(() => {
  http.request.mockReset();
  http.request.mockImplementation(async (path: string) => {
    if (path.includes('retail-prices')) return page([retail]);
    if (path.includes('fair-prices')) {
      const rows = [fair('a', 'Carrot', 'GRADE_1'), fair('b', 'Spinach', 'GRADE_2')];
      return page(path.includes('grade=GRADE_3') ? [] : path.includes('grade=GRADE_2') ? rows.slice(1) : rows);
    }
    return page([]);
  });
});

async function openOverview(codes: string[]) {
  const tree = await mount(<PricingFlow can={makeCan(codes)} onBack={() => undefined} />);
  await press(tree, 'home');
  expect(allText(tree)).toContain('Spinach');
  return tree;
}

describe('A2: pricing overview', () => {
  it('Edit Retail Price needs pricing.retail_price.set', async () => {
    expect(allText(await openOverview(VIEW))).not.toContain(t('pricingOverview.action.editRetailPrice'));
    expect(allText(await openOverview([...VIEW, 'pricing.retail_price.set']))).toContain(t('pricingOverview.action.editRetailPrice'));
  });
  it('View Breakdown opens the breakdown of the tapped crop', async () => {
    const tree = await openOverview(VIEW);
    await press(tree, 'pricingOverview.breakdown.a');
    expect(allText(tree)).toContain('Carrot');
    expect(allText(tree)).toContain('₹55');
    expect(allText(tree)).not.toContain(t('pricingRetail.markup.noRow.title'));
  });
  it('the filter button filters by grade, and an empty result can be reset', async () => {
    const tree = await openOverview(VIEW);
    await press(tree, 'pricingOverview.filter');
    await press(tree, 'pricingCeiling.filter.gradeBox');
    await press(tree, 'pricingCeiling.filter.grade.GRADE_2');
    await press(tree, 'pricingCeiling.filter.apply');
    expect(allText(tree)).toContain('Spinach');
    expect(allText(tree)).not.toContain('Carrot');
    await press(tree, 'pricingOverview.filter');
    await press(tree, 'pricingCeiling.filter.gradeBox');
    await press(tree, 'pricingCeiling.filter.grade.GRADE_3');
    await press(tree, 'pricingCeiling.filter.apply');
    expect(allText(tree)).not.toContain('Spinach');
    await press(tree, 'pricingOverview.filter');
    await press(tree, 'pricingCeiling.filter.reset');
    expect(allText(tree)).toContain('Carrot');
  });
});
