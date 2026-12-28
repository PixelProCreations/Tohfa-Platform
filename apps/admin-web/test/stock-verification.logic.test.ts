/** Physical counts and variance review (BR-107), mapped as the Super Admin mobile app maps them. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  STOCK_CODES,
  buildCountBody,
  canRaiseAdjustment,
  createAttemptKeys,
  mergeById,
  nextPageNumber,
  performRaise,
  recordCountError,
  toVerificationRow,
  verificationDisplay,
  verificationListParams,
  type VerificationDto,
} from '../src/app/features/inventory/stock-verification.logic';

const dto = (p: Partial<VerificationDto> = {}): VerificationDto => ({
  id: 'v1',
  warehouseId: 'w1',
  batchId: 'b1',
  batchCode: 'BATCH-2026-000001',
  cropId: 'tomato',
  grade: 'GRADE_1',
  systemQtyKg: '100.000',
  countedQtyKg: '95.000',
  varianceKg: '-5.000',
  status: 'RECORDED',
  notes: null,
  verifiedAt: '2026-09-24T10:00:00Z',
  adjustmentId: null,
  adjustmentStatus: null,
  ...p,
});
const NAMES = new Map([['tomato', 'Tomato']]);
const all = () => true;

describe('verification rows', () => {
  it('BR-107: shows the figures the server snapshotted, in integer grams, and the crop when known', () => {
    const row = toVerificationRow(dto(), NAMES);
    assert.deepEqual([row.systemGrams, row.countedGrams, row.varianceGrams], [100_000, 95_000, -5_000]);
    assert.equal(row.cropName, 'Tomato');
    assert.equal(toVerificationRow(dto({ cropId: 'x' }), NAMES).cropName, null);
    assert.equal(toVerificationRow(dto({ varianceKg: '-4.900' }), NAMES).varianceGrams, -4_900, 'never recomputed here');
  });

  it('BR-37: a variance still awaiting adjustment approval is Pending Review; an approved one is Completed', () => {
    const show = (p: Partial<VerificationDto>) => verificationDisplay(toVerificationRow(dto(p), NAMES));
    assert.equal(show({ status: 'RECONCILED', adjustmentStatus: 'PENDING' }), 'PENDING_REVIEW');
    assert.equal(show({}), 'PENDING_REVIEW');
    assert.equal(show({ status: 'RECONCILED', adjustmentStatus: 'APPROVED' }), 'COMPLETED');
    assert.equal(show({ status: 'RECONCILED', adjustmentStatus: 'REJECTED' }), 'REJECTED');
    assert.equal(show({ status: 'RECONCILED', countedQtyKg: '100.000', varianceKg: '0.000' }), 'MATCHED');
    assert.equal(show({ status: 'DISPUTED' }), 'DISPUTED');
  });

  it('sends hasVariance as the string the server enum expects and leaves absent filters out', () => {
    assert.deepEqual(verificationListParams({ page: 1, pageSize: 20 }), { page: '1', pageSize: '20' });
    assert.deepEqual(verificationListParams({ warehouseId: 'w', hasVariance: true, page: 2, pageSize: 20 }), {
      warehouseId: 'w',
      hasVariance: 'true',
      page: '2',
      pageSize: '20',
    });
  });

  it('offset paging stops on the last or an empty page, and a shifted page adds no duplicate', () => {
    assert.equal(nextPageNumber({ page: 1, pageSize: 20, total: 21, items: [1] }), 2);
    assert.equal(nextPageNumber({ page: 2, pageSize: 20, total: 40, items: [1] }), null);
    assert.equal(nextPageNumber({ page: 2, pageSize: 20, total: 99, items: [] }), null);
    assert.deepEqual(mergeById([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]), [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  });
});

describe('recording a count', () => {
  it('BR-107: sends only what was counted; zero is a real count', () => {
    assert.deepEqual(buildCountBody({ batchId: 'b1', countedText: ' 37.5 ', notes: '  Rack B3 ' }), {
      ok: true,
      body: { batchId: 'b1', countedQtyKg: '37.500', notes: 'Rack B3' },
    });
    assert.deepEqual(buildCountBody({ batchId: 'b1', countedText: '0', notes: ' ' }), {
      ok: true,
      body: { batchId: 'b1', countedQtyKg: '0.000' },
    });
  });

  it('BR-107a: refuses a missing batch, an unreadable or negative count and over-long notes', () => {
    assert.deepEqual(buildCountBody({ batchId: '', countedText: '1', notes: '' }), { ok: false, error: 'BATCH_REQUIRED' });
    assert.deepEqual(buildCountBody({ batchId: 'b', countedText: '-1', notes: '' }), { ok: false, error: 'COUNT_INVALID' });
    assert.deepEqual(buildCountBody({ batchId: 'b', countedText: '1.2345', notes: '' }), { ok: false, error: 'COUNT_INVALID' });
    assert.deepEqual(buildCountBody({ batchId: 'b', countedText: '1', notes: 'x'.repeat(1001) }), { ok: false, error: 'NOTES_TOO_LONG' });
  });

  it('BR-107: one Idempotency-Key per attempt, reused on retry, replaced when the body changes or after success', () => {
    let n = 0;
    const keys = createAttemptKeys(() => `k${++n}`);
    assert.equal(keys.keyFor('count', { a: 1 }), 'k1');
    assert.equal(keys.keyFor('count', { a: 1 }), 'k1');
    assert.equal(keys.keyFor('raise:v1', { a: 1 }), 'k2');
    assert.equal(keys.keyFor('count', { a: 2 }), 'k3');
    keys.reset('count');
    assert.equal(keys.keyFor('count', { a: 2 }), 'k4');
  });

  it('an unanswered request is reported as unknown, a refusal as refused', () => {
    assert.equal(recordCountError({ status: 0 }).unknown, true);
    assert.equal(recordCountError({ status: 503 }).unknown, true);
    const refused = recordCountError({ problem: { status: 422, code: 'VALIDATION_FAILED' } });
    assert.equal(refused.unknown, false);
    assert.notEqual(refused.message, recordCountError({ status: 0 }).message);
  });
});

describe('raising the variance as an adjustment', () => {
  const row = (p: Partial<VerificationDto> = {}) => toVerificationRow(dto(p), NAMES);

  it('BR-107d: offered only for a RECORDED count with a variance and no adjustment, with stock_adjustment.create', () => {
    assert.equal(canRaiseAdjustment(all, row()), true);
    assert.equal(canRaiseAdjustment(all, row({ varianceKg: '0.000' })), false);
    assert.equal(canRaiseAdjustment(all, row({ status: 'RECONCILED' })), false);
    assert.equal(canRaiseAdjustment(all, row({ adjustmentId: 'a1' })), false);
    assert.equal(canRaiseAdjustment((c) => c === STOCK_CODES.verificationPerform, row()), false);
    assert.equal(canRaiseAdjustment((c) => c === 'inventory.stock_adjustment.create', row()), true);
  });

  it('a plain success re-reads the count', async () => {
    const out = await performRaise({ unknown: false }, { post: async () => undefined, current: async () => dto({ adjustmentId: 'a1' }) });
    assert.equal(out.kind, 'done');
    assert.equal(out.kind === 'done' && out.count?.adjustmentId, 'a1');
  });

  it('after an unknown outcome it re-reads first and does not post again when the adjustment exists', async () => {
    let posts = 0;
    const out = await performRaise(
      { unknown: true },
      { post: async () => void (posts += 1), current: async () => dto({ adjustmentId: 'a1' }) },
    );
    assert.equal(out.kind, 'done');
    assert.equal(posts, 0);
  });

  it('a lost answer whose write landed is a success; one that did not stays unknown', async () => {
    const lost = async () => Promise.reject({ status: 0 });
    const landed = await performRaise({ unknown: false }, { post: lost, current: async () => dto({ adjustmentId: 'a1' }) });
    assert.equal(landed.kind, 'done');
    const open = await performRaise({ unknown: false }, { post: lost, current: async () => dto() });
    assert.deepEqual([open.kind, open.kind === 'failed' && open.unknown], ['failed', true]);
  });

  it('a refusal is not unknown', async () => {
    const out = await performRaise(
      { unknown: false },
      { post: async () => Promise.reject({ problem: { status: 409, code: 'STOCK_UNAVAILABLE' } }), current: async () => dto() },
    );
    assert.deepEqual([out.kind, out.kind === 'failed' && out.unknown], ['failed', false]);
  });
});
