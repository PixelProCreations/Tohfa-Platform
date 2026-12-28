/** Market & Pricing money, dates, DTO mapping and the home KPIs (BR-07, BR-08, BR-09, BR-280). No floats anywhere. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FairPriceDto, RetailPriceDto } from '../src/app/features/pricing/pricing.types';
import { formatPaise, parseRupeesToPaise } from '../src/app/features/pricing/pricing-money.logic';
import {
  buildFairPriceBody,
  buildRetailPriceBody,
  ceilingWindowStatus,
  compareToCeiling,
  derivePricingHomeKpis,
  formatPrice,
  recentCeilingChanges,
  recentChangeCutoff,
  toCeilingHistory,
  toFairPriceRow,
  toPricingMoney,
  toRetailPriceRow,
  todayInIndia,
} from '../src/app/features/pricing/pricing-mappers.logic';

const TODAY = '2026-12-27';

function fair(over: Partial<FairPriceDto> = {}): FairPriceDto {
  return { id: 'f1', cropId: 'c1', cropName: 'Okra', grade: 'GRADE_1', ceilingPrice: '61.25', frequency: 'WEEKLY', effectiveFrom: '2026-12-25', effectiveTo: null, ...over };
}
function retail(over: Partial<RetailPriceDto> = {}): RetailPriceDto {
  return { id: 'r1', cropId: 'c1', cropName: 'Okra', grade: 'GRADE_1', price: '60.00', ceilingPrice: '61.25', markupPct: 12, gstInclusive: true, effectiveFrom: '2026-12-20', effectiveTo: null, ...over };
}

describe('paise conversion', () => {
  it('reads typed rupees into integer paise without a float', () => {
    assert.equal(parseRupeesToPaise('500'), 50000);
    assert.equal(parseRupeesToPaise('500.5'), 50050);
    assert.equal(parseRupeesToPaise(' ₹1,250.25 '), 125025);
    assert.equal(parseRupeesToPaise('1.1'), 110);
    assert.equal(parseRupeesToPaise('0.29'), 29);
  });
  it('refuses anything that is not a rupee amount with at most 2 decimals', () => {
    for (const bad of ['', ' ', 'abc', '-5', '1.234', '.5', '5.', '1e3', 'NaN']) assert.equal(parseRupeesToPaise(bad), null, bad);
  });
  it('formats paise in the admin money format, dropping a whole-rupee .00', () => {
    assert.equal(formatPaise(30000 as never), '₹300');
    assert.equal(formatPaise(2198050 as never), '₹21,980.50');
    assert.equal(formatPrice(toPricingMoney('41.5')), '₹41.50');
    assert.equal(formatPrice(null), null);
  });
  it('treats a value that is not money as unknown, never zero', () => {
    assert.equal(toPricingMoney('120'), '120.00');
    assert.equal(toPricingMoney(120), null);
    assert.equal(toPricingMoney('x'), null);
  });
});

describe('BR-09: retail against the ceiling, in integer paise', () => {
  it('compares below, at and above', () => {
    const c = toPricingMoney('0.30');
    assert.deepEqual(compareToCeiling(toPricingMoney('0.30'), c), { position: 'at', differencePaise: 0, difference: '0.00' });
    assert.equal(compareToCeiling(toPricingMoney('0.31'), c)?.position, 'above');
    assert.equal(compareToCeiling(toPricingMoney('0.10'), c)?.difference, '0.20');
    assert.equal(compareToCeiling(null, c), null);
  });
});

describe('request bodies', () => {
  it('BR-08: a ceiling must be above 0, and goes out as a 2-dp decimal string', () => {
    const form = { cropId: 'c1', grade: 'GRADE_2' as const, ceilingInput: '48.5', effectiveFrom: TODAY, frequency: 'DAILY' as const, notes: ' why ' };
    assert.deepEqual(buildFairPriceBody(form), { cropId: 'c1', grade: 'GRADE_2', ceilingPrice: '48.50', effectiveFrom: TODAY, frequency: 'DAILY', notes: 'why' });
    assert.equal(buildFairPriceBody({ ...form, ceilingInput: '0' }), null);
    assert.equal(buildFairPriceBody({ ...form, ceilingInput: '4.123' }), null);
  });
  it('sends markup and the GST flag only when known', () => {
    assert.deepEqual(buildRetailPriceBody({ cropId: 'c1', grade: 'GRADE_1', priceInput: '₹55', effectiveFrom: TODAY }), { cropId: 'c1', grade: 'GRADE_1', price: '55.00', effectiveFrom: TODAY });
    assert.deepEqual(buildRetailPriceBody({ cropId: 'c1', grade: 'GRADE_1', priceInput: '55', effectiveFrom: TODAY, markupPct: 10, gstInclusive: false }), { cropId: 'c1', grade: 'GRADE_1', price: '55.00', effectiveFrom: TODAY, markupPct: 10, gstInclusive: false });
  });
});

describe('dates and windows', () => {
  it('dates a ceiling in Asia/Kolkata', () => {
    assert.equal(todayInIndia(new Date('2026-12-26T18:29:00Z')), '2026-12-26');
    assert.equal(todayInIndia(new Date('2026-12-26T18:30:00Z')), '2026-12-27');
  });
  it('knows current, scheduled and historical', () => {
    assert.equal(ceilingWindowStatus('2026-12-28', null, TODAY), 'scheduled');
    assert.equal(ceilingWindowStatus('2026-12-01', '2026-12-26', TODAY), 'historical');
    assert.equal(ceilingWindowStatus('2026-12-01', TODAY, TODAY), 'current');
  });
});

describe('history rows', () => {
  it('takes the previous ceiling from the next older row of the same grade, and never guesses it', () => {
    const rows = toCeilingHistory([fair({ id: 'a', ceilingPrice: '70.00' }), fair({ id: 'x', grade: 'GRADE_2', ceilingPrice: '9.00' }), fair({ id: 'b', ceilingPrice: '60.00' })], TODAY);
    assert.equal(rows[0]?.previousCeiling, '60.00');
    assert.equal(rows[1]?.previousCeiling, null);
    assert.equal(rows[2]?.previousCeiling, null);
  });
});

describe('home KPIs', () => {
  const input = {
    fair: [fair(), fair({ id: 'f2', cropId: 'c2', effectiveFrom: '2026-12-01' }), fair({ id: 'f3', effectiveFrom: '2026-12-30' })].map((d) => toFairPriceRow(d, TODAY)),
    fairComplete: true,
    retail: [retail(), retail({ id: 'r2', price: '70.00' })].map(toRetailPriceRow),
    retailComplete: true,
    today: TODAY,
  };
  it('counts what the lists hold', () => {
    const k = derivePricingHomeKpis(input);
    assert.equal(k.activeFairPrices, 2);
    assert.equal(k.retailPriceRecords, 2);
    assert.equal(k.recentChanges7d, 1);
  });
  it('is unknown while a list still has a page to load', () => {
    const k = derivePricingHomeKpis({ ...input, fairComplete: false, retailComplete: false });
    assert.equal(k.activeFairPrices, null);
    assert.equal(k.recentChanges7d, null);
    assert.equal(k.retailPriceRecords, null);
  });
  it('lists the recent changes newest first, inside 7 days including today', () => {
    assert.equal(recentChangeCutoff(TODAY), '2026-12-21');
    assert.deepEqual(recentCeilingChanges(input.fair, TODAY, 3).map((r) => r.id), ['f1']);
  });
});
