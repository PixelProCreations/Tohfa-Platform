/** Set Fair Price Ceilings and Set / Edit Retail Price: per-grade validation and payloads (BR-08, BR-09, BR-281, BR-282). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FairPriceCreateBody } from '../src/app/features/pricing/pricing.types';
import {
  ceilingBatch,
  ceilingFormRows,
  cropOptions,
  effectiveDateError,
  nextDayIso,
  retailFormRows,
  rowErrorsFromBulkFailure,
  toSellableGrades,
  type CeilingFormInput,
  type RetailFormInput,
} from '../src/app/features/pricing/pricing-forms.logic';
import { toPricingMoney, toRetailPriceRow } from '../src/app/features/pricing/pricing-mappers.logic';

const TODAY = '2026-12-27';
const GRADES = ['GRADE_1', 'GRADE_2', 'GRADE_3'] as const;

function form(over: Partial<CeilingFormInput> = {}): CeilingFormInput {
  return { cropId: 'c1', grades: GRADES, ceilings: {}, retails: {}, saved: {}, canSetRetail: true, effectiveFrom: TODAY, frequency: 'WEEKLY', ...over };
}

describe('grades', () => {
  it('offers only G1 to G3, never REJECT, all three when the crop names none', () => {
    assert.deepEqual(toSellableGrades(['REJECT', 'GRADE_2', 'GRADE_1']), ['GRADE_1', 'GRADE_2']);
    assert.deepEqual(toSellableGrades([]), GRADES);
    assert.deepEqual(toSellableGrades(['REJECT']), GRADES);
    assert.deepEqual(toSellableGrades(null), GRADES);
  });
  it('lists active crops by name with their category', () => {
    const options = cropOptions(
      [
        { id: 'b', name: 'Tomato', categoryId: 'v', isActive: true, supportedGrades: ['GRADE_1'] },
        { id: 'a', name: 'Apple', categoryId: 'f', isActive: true, supportedGrades: null },
        { id: 'z', name: 'Old', categoryId: 'f', isActive: false, supportedGrades: null },
      ],
      new Map([['v', 'Vegetables']]),
    );
    assert.deepEqual(options.map((o) => [o.cropName, o.categoryName, o.supportedGrades.length]), [['Apple', null, 3], ['Tomato', 'Vegetables', 1]]);
  });
});

describe('effective date', () => {
  it('refuses a past or unreadable day', () => {
    assert.equal(effectiveDateError(TODAY, TODAY), false);
    assert.equal(effectiveDateError('2026-12-28', TODAY), false);
    assert.equal(effectiveDateError('2026-12-26', TODAY), true);
    assert.equal(effectiveDateError('', TODAY), true);
    assert.equal(effectiveDateError('2026-02-31', TODAY), true);
  });
  it('knows the next day over a month and year end', () => {
    assert.equal(nextDayIso('2026-12-31'), '2027-01-01');
  });
});

describe('ceiling form', () => {
  it('sends only typed grades, as one MANUAL batch', () => {
    const rows = ceilingFormRows(form({ ceilings: { GRADE_1: '60', GRADE_3: '30.5' }, retails: { GRADE_1: '60', GRADE_3: '30' } }));
    assert.ok(rows.every((r) => !r.priceInvalid && r.retailError === null));
    const batch = ceilingBatch(rows, '  drought  ');
    assert.deepEqual(batch.payload, {
      mode: 'MANUAL',
      note: 'drought',
      items: [
        { cropId: 'c1', grade: 'GRADE_1', ceilingPrice: '60.00', effectiveFrom: TODAY, frequency: 'WEEKLY', source: 'MANUAL' },
        { cropId: 'c1', grade: 'GRADE_3', ceilingPrice: '30.50', effectiveFrom: TODAY, frequency: 'WEEKLY', source: 'MANUAL' },
      ],
    });
    assert.deepEqual(batch.retail.map((b) => [b.grade, b.price, b.effectiveFrom]), [['GRADE_1', '60.00', TODAY], ['GRADE_3', '30.00', TODAY]]);
    assert.equal('note' in (ceilingBatch(rows, '  ').payload ?? {}), false);
  });
  it('BR-08: refuses a zero, negative or over-precise ceiling', () => {
    for (const raw of ['0', '-1', '1.234', 'x']) {
      const row = ceilingFormRows(form({ ceilings: { GRADE_1: raw }, retails: { GRADE_1: '1' } }))[0];
      assert.equal(row?.priceInvalid, true, raw);
      assert.equal(row?.item, null);
    }
  });
  it('BR-09: the retail price may equal but not exceed the new ceiling', () => {
    const at = ceilingFormRows(form({ ceilings: { GRADE_1: '60' }, retails: { GRADE_1: '60.00' } }))[0];
    const over = ceilingFormRows(form({ ceilings: { GRADE_1: '60' }, retails: { GRADE_1: '60.01' } }))[0];
    assert.equal(at?.retailError, null);
    assert.equal(over?.retailError, 'pricingUpdate.fair.retailAboveCeiling');
    assert.equal(over?.retailBody, null);
  });
  it('asks for the retail price of a new ceiling, unless the caller cannot set one', () => {
    assert.equal(ceilingFormRows(form({ ceilings: { GRADE_1: '60' } }))[0]?.retailError, 'pricingUpdate.fair.retailRequired');
    const noRetail = ceilingFormRows(form({ ceilings: { GRADE_1: '60' }, canSetRetail: false }))[0];
    assert.equal(noRetail?.retailError, null);
    assert.equal(noRetail?.retailBody, null);
  });
  it('needs a ceiling first, but accepts one this form stored a moment ago', () => {
    assert.equal(ceilingFormRows(form({ retails: { GRADE_1: '50' } }))[0]?.retailError, 'pricingUpdate.fair.retailNeedsCeiling');
    const saved = toPricingMoney('60.00');
    assert.ok(saved);
    const retry = ceilingFormRows(form({ retails: { GRADE_1: '50' }, saved: { GRADE_1: saved } }));
    assert.equal(retry[0]?.retailError, null);
    const batch = ceilingBatch(retry, '');
    assert.equal(batch.payload, null);
    assert.equal(batch.retail.length, 1);
  });
  it('BR-281: puts each refusal on its own grade', () => {
    const sent = GRADES.map((grade) => ({ cropId: 'c1', grade, ceilingPrice: '1.00', effectiveFrom: TODAY })) as FairPriceCreateBody[];
    const err = {
      problem: {
        status: 422,
        code: 'VALIDATION_FAILED',
        meta: { errors: [{ index: 0, reason: 'SAME_DATE_EXISTS' }, { index: 1, reason: 'SCHEDULED_CONFLICT', scheduledFrom: '2027-01-01' }] },
        errors: { 'body.items.2.ceilingPrice': ['bad'], 'body.items.0.effectiveFrom': ['past'] },
      },
    };
    assert.deepEqual(rowErrorsFromBulkFailure(err, sent), {
      GRADE_1: { key: 'pricingUpdate.bulk.statusSameDate' },
      GRADE_2: { key: 'pricingUpdate.bulk.statusScheduled', params: { date: '2027-01-01' } },
      GRADE_3: { key: 'pricingUpdate.fair.rowPriceInvalid' },
    });
    assert.deepEqual(rowErrorsFromBulkFailure({ problem: { errors: { 'body.items.0.effectiveFrom': ['past'] } } }, sent), {});
    assert.deepEqual(rowErrorsFromBulkFailure(new Error('x'), sent), {});
  });
});

describe('retail form', () => {
  const current = toRetailPriceRow({ id: 'r', cropId: 'c1', grade: 'GRADE_1', price: '50.00', ceilingPrice: '60.00', markupPct: 15, gstInclusive: false, effectiveFrom: '2026-12-01' });
  function retail(over: Partial<RetailFormInput> = {}): RetailFormInput {
    return { cropId: 'c1', grades: GRADES, prices: {}, today: TODAY, ceilingOf: (g) => (g === 'GRADE_3' ? null : toPricingMoney('60.00')), currentOf: (g) => (g === 'GRADE_1' ? current : null), ...over };
  }
  it('carries the markup and GST flag of the current price', () => {
    assert.deepEqual(retailFormRows(retail({ prices: { GRADE_1: '55' } }))[0]?.body, { cropId: 'c1', grade: 'GRADE_1', price: '55.00', effectiveFrom: TODAY, markupPct: 15, gstInclusive: false });
  });
  it('BR-282: starts tomorrow when a price already started today', () => {
    const row = retailFormRows(retail({ prices: { GRADE_1: '55' }, currentOf: () => ({ ...current, effectiveFrom: TODAY }) }))[0];
    assert.equal(row?.startsTomorrow, true);
    assert.equal(row?.body?.effectiveFrom, '2026-12-28');
  });
  it('BR-09: refuses a price above the ceiling, without a ceiling, or malformed', () => {
    const rows = retailFormRows(retail({ prices: { GRADE_1: '60.01', GRADE_2: '0', GRADE_3: '10' } }));
    assert.deepEqual(rows.map((r) => r.error), ['pricingUpdate.fair.retailAboveCeiling', 'pricingUpdate.fair.retailInvalid', 'pricingUpdate.retail.rowNoCeiling']);
    assert.ok(rows.every((r) => r.body === null));
    assert.equal(rows[0]?.aboveCeiling, true);
  });
});
