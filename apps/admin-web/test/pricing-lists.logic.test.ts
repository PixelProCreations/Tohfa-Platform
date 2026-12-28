/** Market & Pricing lists: ceiling and retail cards, filters, breakdown, history picker (BR-08, BR-09, BR-280). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FairPriceDto, RetailPriceDto } from '../src/app/features/pricing/pricing.types';
import {
  ceilingKpis,
  filterCeilingRows,
  groupCeilingRowsByCrop,
  INITIAL_CEILING_FILTERS,
  parseInForceDate,
  priceText,
  toFairListFilters,
} from '../src/app/features/pricing/pricing-ceiling.logic';
import { historyCropChoices, historyDetailRows } from '../src/app/features/pricing/pricing-history.logic';
import { toCeilingHistory, toFairPriceRow, toRetailPriceRow } from '../src/app/features/pricing/pricing-mappers.logic';
import { filterRetailRows, groupRetailRowsByCrop, markupView, retailCropCardView, toRetailListFilters } from '../src/app/features/pricing/pricing-retail.logic';

const TODAY = '2026-12-27';
const fair = (over: Partial<FairPriceDto> = {}) =>
  toFairPriceRow({ id: 'f', cropId: 'c1', cropName: 'Okra', grade: 'GRADE_1', ceilingPrice: '61.25', frequency: 'WEEKLY', effectiveFrom: '2026-12-01', effectiveTo: null, ...over }, TODAY);
const retail = (over: Partial<RetailPriceDto> = {}) =>
  toRetailPriceRow({ id: 'r', cropId: 'c1', cropName: 'Okra', grade: 'GRADE_1', price: '60.00', ceilingPrice: '61.25', markupPct: 12, effectiveFrom: '2026-12-01', ...over });
const ALL = { canViewRetail: true, canViewCeiling: true, canEditRetail: true };

describe('ceilings', () => {
  it('groups a crop into one card with its three grades', () => {
    const groups = groupCeilingRowsByCrop([fair({ id: 'b', grade: 'GRADE_2' }), fair({ id: 'a' }), fair({ id: 'c', cropId: 'c2', grade: 'REJECT' })]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.primaryRow.id, 'a');
    assert.equal(groups[0]?.grade3, null);
    assert.equal(priceText(groups[0]?.grade1?.ceilingPrice ?? null), '₹61.25/kg');
    assert.equal(priceText(null), '—');
  });
  it('counts total, active and upcoming, or nothing before the list is in', () => {
    assert.deepEqual(ceilingKpis([fair(), fair({ effectiveFrom: '2026-12-30' })]), { total: '2', active: '1', upcoming: '1' });
    assert.deepEqual(ceilingKpis(null), { total: '—', active: '—', upcoming: '—' });
  });
  it('narrows by crop or grade label', () => {
    const rows = [fair(), fair({ cropName: 'Beans', grade: 'GRADE_2' })];
    assert.equal(filterCeilingRows(rows, 'okr').length, 1);
    assert.equal(filterCeilingRows(rows, 'grade 2').length, 1);
    assert.equal(filterCeilingRows(rows, ' ').length, 2);
  });
  it('sends only real filters, and reads dd-mm-yyyy', () => {
    assert.deepEqual(toFairListFilters(INITIAL_CEILING_FILTERS), {});
    assert.deepEqual(toFairListFilters({ grade: 'REJECT', categoryId: 'v', inForceOn: '05-12-2026' }), { grade: 'REJECT', categoryId: 'v', effectiveOn: '2026-12-05' });
    assert.deepEqual(parseInForceDate('31-02-2026'), { kind: 'invalid' });
    assert.deepEqual(parseInForceDate('2026-12-05'), { kind: 'invalid' });
  });
});

describe('retail', () => {
  it('BR-09: one grade above its ceiling flags the crop', () => {
    const group = groupRetailRowsByCrop([retail(), retail({ id: 'r2', grade: 'GRADE_2', price: '70.00', effectiveFrom: '2026-12-10' })])[0];
    assert.ok(group);
    const card = retailCropCardView(group, ALL);
    assert.equal(card.badge, 'above');
    assert.equal(card.dateLine, '10 Dec 2026 · Grade 2');
    assert.deepEqual(card.cells.map((c) => c.price), ['₹60/kg', '₹70/kg', '—']);
    assert.equal(retailCropCardView(group, { ...ALL, canViewCeiling: false }).badge, null);
  });
  it('filters by grade and category on the server and by text on the loaded rows', () => {
    assert.deepEqual(toRetailListFilters({ grade: 'ALL' }), {});
    assert.deepEqual(toRetailListFilters({ grade: 'GRADE_1', categoryId: 'v' }), { grade: 'GRADE_1', categoryId: 'v' });
    assert.equal(filterRetailRows([retail()], 'zzz').length, 0);
  });
  it('breaks down only what the API knows: retail, ceiling and markup', () => {
    const view = markupView(retail(), { canView: true, canViewCeiling: true });
    assert.deepEqual([view.retail, view.ceiling, view.markup, view.validation], ['₹60', '₹61.25', '12%', 'Retail price within the ceiling']);
    for (const value of [view.purchasePrice, view.costComponents, view.expenses, view.freight, view.loading, view.unloading, view.customerDiscount, view.finalPrice]) assert.equal(value, '—');
  });
});

describe('history', () => {
  it('offers priced crop grades, then the crops with no ceiling yet', () => {
    const choices = historyCropChoices(
      [fair(), fair({ id: 'f2', grade: 'GRADE_2' }), fair({ id: 'f3' })],
      [
        { id: 'c1', name: 'Okra', categoryId: 'v', isActive: true, supportedGrades: null },
        { id: 'c5', name: 'Beans', categoryId: 'v', isActive: true, supportedGrades: ['GRADE_2'] },
        { id: 'c6', name: 'Gone', categoryId: 'v', isActive: false, supportedGrades: null },
      ],
      new Map([['v', 'Vegetables']]),
    );
    assert.deepEqual(choices.map((c) => `${c.cropId}:${c.grade}`), ['c1:GRADE_1', 'c1:GRADE_2', 'c5:GRADE_2']);
    assert.equal(choices[2]?.categoryName, 'Vegetables');
  });
  it('leaves what the API does not record as the dash', () => {
    const row = toCeilingHistory([{ id: 'h', cropId: 'c1', cropName: 'Okra', grade: 'GRADE_1', ceilingPrice: '70.00', effectiveFrom: '2026-12-01', effectiveTo: null, notes: 'Rain' }], TODAY)[0];
    assert.ok(row);
    const rows = new Map(historyDetailRows(row).map((r) => [r.key, r.value]));
    for (const key of ['previous', 'reason', 'changedBy', 'recorded', 'validation', 'auditRef']) assert.equal(rows.get(key), '—', key);
    assert.equal(rows.get('until'), 'No end date');
    assert.equal(rows.get('notes'), 'Rain');
  });
});
