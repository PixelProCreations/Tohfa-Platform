/** Listing Approval Queue: rows, grade tabs, approve / reject / counter payloads (BR-07, BR-10, BR-11, BR-29). */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  approveBody,
  filterByGrade,
  formatQuantityKg,
  isAboveCeiling,
  listingAccess,
  listingWriteFingerprint,
  pendingListingCount,
  REJECT_REASON_CODES,
  toListingQueueRow,
  toWarehouseOptions,
  validateCounterDraft,
  validateRejectDraft,
} from '../src/app/features/pricing/pricing-listings.logic';

const dto = { id: 'l1', cropId: 'c1', cropName: 'Okra', grade: 'GRADE_1', quantityKg: '80.000', askingPricePerKg: '61.26', ceilingPricePerKg: '61.25', status: 'PENDING_APPROVAL', createdAt: '2026-12-26T00:00:00Z', farmerName: 'A', tohfaFarmerId: 'TF-1' };

describe('queue', () => {
  it('maps a listing, an unknown value to nothing', () => {
    const row = toListingQueueRow(dto);
    assert.equal(row.askingPrice, '61.26');
    assert.equal(isAboveCeiling(row), true);
    const bare = toListingQueueRow({ ...dto, cropName: ' ', ceilingPricePerKg: null, grade: 'A', farmerName: null });
    assert.deepEqual([bare.cropName, bare.ceilingPrice, bare.grade, bare.farmerName, isAboveCeiling(bare)], [null, null, null, null, false]);
  });
  it('filters the loaded rows by grade tab', () => {
    const rows = [toListingQueueRow(dto), toListingQueueRow({ ...dto, id: 'l2', grade: 'GRADE_2' })];
    assert.equal(filterByGrade(rows, 'ALL').length, 2);
    assert.deepEqual(filterByGrade(rows, 'GRADE_2').map((r) => r.id), ['l2']);
    assert.equal(filterByGrade(rows, 'GRADE_3').length, 0);
  });
  it('trims a quantity as text', () => {
    assert.equal(formatQuantityKg('80.000'), '80');
    assert.equal(formatQuantityKg('12.500'), '12.5');
    assert.equal(formatQuantityKg('100'), '100');
    assert.equal(formatQuantityKg(null), null);
  });
  it('takes the pending count from the server summary only', () => {
    const page = { items: [], page: { nextCursor: null, hasMore: false }, summary: { total: 9, pending: 0, counterOffered: 0, approved: 0, rejected: 0, expired: 0 } };
    assert.equal(pendingListingCount(page, null), 0);
    assert.equal(pendingListingCount(page, new Error('x')), null);
    assert.equal(pendingListingCount(undefined, null), null);
  });
  it('BR-29: each action has its own code', () => {
    assert.deepEqual(listingAccess((c) => c === 'listing.reject'), { view: false, approve: false, reject: true, counter: false });
  });
});

describe('approve', () => {
  it('needs a destination warehouse', () => {
    assert.equal(approveBody(undefined), null);
    assert.equal(approveBody(' '), null);
    assert.deepEqual(approveBody('w1'), { warehouseId: 'w1' });
  });
  it('gives two listings with the same body two fingerprints', () => {
    assert.notEqual(listingWriteFingerprint('l1', { warehouseId: 'w' }), listingWriteFingerprint('l2', { warehouseId: 'w' }));
  });
  it('lists active warehouses first, MAIN before SUB, then by name', () => {
    const w = (name: string, type: 'MAIN' | 'SUB', isActive = true) => ({ id: name, code: name, name, type, isActive });
    assert.deepEqual(toWarehouseOptions([w('Z', 'SUB'), w('A', 'SUB'), w('Off', 'MAIN', false), w('M', 'MAIN')]).map((o) => o.name), ['M', 'A', 'Z', 'Off']);
  });
});

describe('reject', () => {
  it('needs a code and a reason of 5 to 500 characters after trimming', () => {
    assert.equal(REJECT_REASON_CODES.length, 6);
    assert.deepEqual(validateRejectDraft({ reasonCode: null, reason: 'abcd ' }), { ok: false, errors: { reasonCode: true, reason: true } });
    assert.deepEqual(validateRejectDraft({ reasonCode: 'OTHER', reason: ' abcde ' }), { ok: true, body: { reasonCode: 'OTHER', reason: 'abcde' } });
    assert.equal(validateRejectDraft({ reasonCode: 'OTHER', reason: 'x'.repeat(500) }).ok, true);
    assert.equal(validateRejectDraft({ reasonCode: 'OTHER', reason: 'x'.repeat(501) }).ok, false);
  });
});

describe('counter-offer', () => {
  it('sends the price as a 2-dp string and the quantity as typed', () => {
    assert.deepEqual(validateCounterDraft({ price: '41.5', quantity: ' 80.125 ', message: ' ok ' }), { ok: true, body: { pricePerKg: '41.50', quantityKg: '80.125', message: 'ok' } });
    assert.deepEqual(validateCounterDraft({ price: '41', quantity: '80', message: '' }), { ok: true, body: { pricePerKg: '41.00', quantityKg: '80' } });
  });
  it('refuses a zero or over-precise price or quantity and a long message', () => {
    assert.deepEqual(validateCounterDraft({ price: '0', quantity: '0.000', message: 'x'.repeat(501) }), { ok: false, errors: { price: true, quantity: true, message: true } });
    assert.equal(validateCounterDraft({ price: '1.234', quantity: '1', message: '' }).ok, false);
    assert.equal(validateCounterDraft({ price: '1', quantity: '1.2345', message: '' }).ok, false);
  });
});
