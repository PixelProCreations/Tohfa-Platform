/** Bulk Update Ceilings: preview request, row mapping, ticking and the MANUAL batch (BR-08, BR-281). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { BulkPreviewRowDto } from '../src/app/features/pricing/pricing.types';
import {
  bulkItems,
  bulkPayload,
  bulkPreviewRequest,
  bulkRowErrors,
  bulkRowView,
  changesPrice,
  formatChangeHundredths,
  rowKey,
  validOverrides,
  warningTotals,
} from '../src/app/features/pricing/pricing-bulk.logic';

const DATE = '2026-12-28';
function row(over: Partial<BulkPreviewRowDto> = {}): BulkPreviewRowDto {
  return {
    cropId: 'c1', cropName: 'Okra', categoryId: 'v', categorySlug: 'veg', categoryName: 'Vegetables', grade: 'GRADE_1',
    basisFairPriceId: 'f1', currentCeiling: '60.00' as never, currentEffectiveFrom: '2026-12-01', proposedCeiling: '65.00' as never,
    changeHundredths: 833, source: 'MANUAL', status: 'READY', scheduledFrom: null,
    warnings: { retailAbove: [], listingsAbove: 0, customerPriceFollows: false }, ...over,
  };
}

describe('preview request', () => {
  it('is always MANUAL and carries only what is set', () => {
    assert.deepEqual(bulkPreviewRequest({ categoryId: 'ALL', cropId: 'ALL', grade: 'ALL', effectiveFrom: DATE, overrides: {} }), { effectiveFrom: DATE, mode: 'MANUAL' });
    assert.deepEqual(bulkPreviewRequest({ categoryId: 'v', cropId: 'c1', grade: 'GRADE_2', effectiveFrom: DATE, overrides: { 'c1:GRADE_2': '12.5', 'c1:GRADE_1': 'x' } }), {
      effectiveFrom: DATE,
      mode: 'MANUAL',
      filter: { categoryIds: ['v'], cropIds: ['c1'], grades: ['GRADE_2'] },
      overrides: [{ cropId: 'c1', grade: 'GRADE_2', ceilingPrice: '12.50' }],
    });
  });
  it('leaves out blank, zero and malformed prices', () => {
    assert.deepEqual(validOverrides({ 'a:GRADE_1': '', 'b:GRADE_1': '0', 'c:GRADE_1': '1.999' }), []);
  });
});

describe('batch', () => {
  it('sends the ready, ticked rows with their basis and stored frequency', () => {
    const other = row({ cropId: 'c2', basisFairPriceId: null });
    const rows = [row(), other, row({ cropId: 'c3', status: 'NO_BASIS' })];
    const ticked = { 'c1:GRADE_1': true, 'c2:GRADE_1': true, 'c3:GRADE_1': true };
    const items = bulkItems(rows, ticked, new Map([['c1:GRADE_1', 'DAILY']]), DATE);
    assert.deepEqual(items, [
      { cropId: 'c1', grade: 'GRADE_1', ceilingPrice: '65.00', effectiveFrom: DATE, frequency: 'DAILY', basisFairPriceId: 'f1', source: 'MANUAL' },
      { cropId: 'c2', grade: 'GRADE_1', ceilingPrice: '65.00', effectiveFrom: DATE, basisFairPriceId: null, source: 'MANUAL' },
    ]);
    assert.deepEqual(bulkPayload(items ?? [], ' note '), { mode: 'MANUAL', note: 'note', items });
  });
  it('has nothing to send without a ticked ready row, or with one the server proposed nothing for', () => {
    assert.equal(bulkItems([row()], {}, new Map(), DATE), null);
    assert.equal(bulkItems([row({ proposedCeiling: null })], { 'c1:GRADE_1': true }, new Map(), DATE), null);
  });
});

describe('rows', () => {
  it('ticks a row only when the typed price changes the ceiling', () => {
    assert.equal(changesPrice(row(), '61'), true);
    assert.equal(changesPrice(row(), '60.00'), false);
    assert.equal(changesPrice(row(), ''), false);
    assert.equal(changesPrice(row({ currentCeiling: null }), '5'), true);
  });
  it('writes the change in whole hundredths of a percent', () => {
    assert.equal(formatChangeHundredths(833), '+8.33%');
    assert.equal(formatChangeHundredths(-500), '-5%');
    assert.equal(formatChangeHundredths(-5), '-0.05%');
    assert.equal(formatChangeHundredths(null), '—');
  });
  it('shows custom, missing, untouched and blocked rows as mobile does', () => {
    const cell = (r: BulkPreviewRowDto, typed?: string) => bulkRowView(r, typed, undefined).change;
    assert.deepEqual(cell(row()), { text: 'Custom', tone: 'plain' });
    assert.deepEqual(cell(row({ status: 'NO_BASIS', source: null, currentCeiling: null })), { text: 'Missing', tone: 'danger' });
    assert.deepEqual(cell(row({ status: 'NOT_CHANGED_IN_MANUAL', source: null, currentCeiling: null })), { text: 'Missing', tone: 'danger' });
    assert.deepEqual(cell(row({ status: 'NOT_CHANGED_IN_MANUAL', source: null })), { text: '—', tone: 'plain' });
    assert.deepEqual(cell(row({ status: 'SAME_DATE_EXISTS', source: null })), { text: 'Already changed for this date', tone: 'danger' });
    assert.deepEqual(cell(row({ status: 'SCHEDULED_CONFLICT', source: null, scheduledFrom: '2027-01-02' })), { text: 'Scheduled on 2027-01-02', tone: 'danger' });
  });
  it('shows one note per row: its error, else the first warning', () => {
    const warned = row({ warnings: { retailAbove: [{ retailPriceId: 'r', price: '70.00' as never }], listingsAbove: 2, customerPriceFollows: true } });
    assert.deepEqual(bulkRowView(warned, undefined, 'No').note, { text: 'No', error: true });
    assert.deepEqual(bulkRowView(warned, undefined, undefined).note, { text: 'Retail ₹70.00 is above the new ceiling', error: false });
    assert.equal(bulkRowView(row(), undefined, undefined).note, null);
    assert.deepEqual(warningTotals([warned, row()]), { retail: 1, listings: 2 });
  });
  it('ties a refusal to its row by index or by crop and grade', () => {
    const items = bulkItems([row()], { 'c1:GRADE_1': true }, new Map(), DATE) ?? [];
    const err = { problem: { title: 'T', errors: { 'body.items.0.ceilingPrice': ['Too high'], note: ['Long'] }, meta: { errors: [{ cropId: 'c9', grade: 'GRADE_2', message: 'Stale' }] } } };
    assert.deepEqual(bulkRowErrors(err, items), { 'c1:GRADE_1': 'Too high', note: 'Long', 'c9:GRADE_2': 'Stale' });
    assert.equal(rowKey('c1', 'GRADE_1'), 'c1:GRADE_1');
  });
});
