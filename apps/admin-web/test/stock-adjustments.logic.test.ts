/**
 * Manual stock adjustments (docs/openapi.yaml /admin/stock-adjustments, BR-37). Mirrors the Super
 * Admin mobile mapping (roles/admin/screens/warehouse/inventory/adjustmentMappers.ts).
 * Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  ADJUSTMENT_CODES,
  adjustmentActions,
  adjustmentListParams,
  appendPage,
  buildCreateAdjustmentBody,
  cropNamesOf,
  directionsFor,
  performDecision,
  presetBatchId,
  presetBatchStep,
  rejectReasonOf,
  signedKgLabel,
  toAdjustmentBatchOption,
  toAdjustmentView,
  type AdjustmentDraft,
  type StockAdjustmentDto,
} from '../src/app/features/inventory/stock-adjustments.logic';
import { STOCK_ADJUSTMENTS_STRINGS as S } from '../src/app/features/inventory/stock-adjustments.strings';

function dto(partial: Partial<StockAdjustmentDto> = {}): StockAdjustmentDto {
  return {
    id: '3f2a9c1b-0000-4000-8000-000000000001',
    adjustmentCode: 'ADJ-000012',
    batchId: 'b1',
    batchCode: 'B-001',
    warehouseId: 'w1',
    cropId: 'c1',
    grade: 'GRADE_1',
    adjustmentType: 'SHRINKAGE',
    qtyDeltaKg: '-2.500',
    reason: 'Moisture loss in cold store.',
    status: 'PENDING',
    createdByName: 'Asha',
    createdAt: '2026-10-12T10:24:00Z',
    approvedByName: null,
    approvedAt: null,
    rejectedAt: null,
    rejectionReason: null,
    verificationId: null,
    ...partial,
  };
}

function draft(partial: Partial<AdjustmentDraft> = {}): AdjustmentDraft {
  return {
    batchId: 'b1',
    type: 'DAMAGE',
    direction: 'remove',
    qtyText: '2.5',
    reason: 'Crushed crate',
    availableGrams: 10_000,
    ...partial,
  };
}

const nameOf = (id: string): string => (id === 'w1' ? 'Ooty' : 'Another warehouse');
const errorOf = (d: AdjustmentDraft): string => {
  const r = buildCreateAdjustmentBody(d);
  return r.ok ? 'ok' : r.error;
};

describe('BR-37: adjustment list', () => {
  it('pages by number and leaves unset filters out of the strict query', () => {
    assert.deepEqual(adjustmentListParams({ status: '', warehouseId: '' }, 1, 20), { page: '1', pageSize: '20' });
    assert.deepEqual(adjustmentListParams({ status: 'PENDING', warehouseId: 'w1' }, 2, 20), {
      status: 'PENDING',
      warehouseId: 'w1',
      page: '2',
      pageSize: '20',
    });
  });

  it('appends a page without repeating a row the offsets shifted', () => {
    assert.deepEqual(appendPage([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]), [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  });
});

describe('BR-37: adjustment view', () => {
  it('maps the wire row to labels', () => {
    const v = toAdjustmentView(dto(), new Map([['c1', 'Carrot']]), nameOf);
    assert.equal(v.ref, 'ADJ-000012');
    assert.equal(v.productLabel, 'Carrot · Grade 1');
    assert.equal(v.warehouseName, 'Ooty');
    assert.equal(v.typeLabel, 'Shrinkage');
    assert.equal(v.deltaText, '-2.5 kg');
    assert.equal(v.statusLabel, 'Pending approval');
    assert.equal(v.statusBadge, 'tohfa-badge-warning');
    assert.equal(v.createdAt, '12 Oct 2026, 03:54 PM');
    assert.equal(v.decidedAt, null);
    assert.equal(v.createdByName, 'Asha');
  });

  it('falls back when the code, crop name or creator is missing', () => {
    const v = toAdjustmentView(dto({ adjustmentCode: null, createdByName: ' ' }), new Map(), nameOf);
    assert.equal(v.ref, '3F2A9C1B');
    assert.equal(v.productLabel, 'Grade 1');
    assert.equal(v.createdByName, null);
  });

  it('takes the decision time from whichever decision was made', () => {
    assert.equal(toAdjustmentView(dto({ status: 'APPROVED', approvedAt: '2026-10-12T10:24:00Z' }), new Map(), nameOf).decidedAt, '12 Oct 2026, 03:54 PM');
    assert.equal(toAdjustmentView(dto({ status: 'REJECTED', rejectedAt: '2026-10-12T10:24:00Z' }), new Map(), nameOf).decidedAt, '12 Oct 2026, 03:54 PM');
  });

  it('signs quantities and dashes an unreadable one', () => {
    assert.equal(signedKgLabel(5000), '+5 kg');
    assert.equal(signedKgLabel(-1250), '-1.25 kg');
    assert.equal(signedKgLabel(null), '—');
  });

  it('names crops from batches, skipping unnamed ones', () => {
    assert.deepEqual([...cropNamesOf([{ cropId: 'c1', cropName: 'Carrot' }, { cropId: 'c2' }])], [['c1', 'Carrot']]);
  });
});

describe('BR-37a: approve and reject gating', () => {
  const holding = (...codes: string[]) => (code: string) => codes.includes(code);

  it('offers both only on PENDING and only with the approve code', () => {
    assert.deepEqual(adjustmentActions('PENDING', holding(ADJUSTMENT_CODES.approve)), { approve: true, reject: true });
    assert.deepEqual(adjustmentActions('PENDING', holding(ADJUSTMENT_CODES.create)), { approve: false, reject: false });
    assert.deepEqual(adjustmentActions('APPROVED', holding(ADJUSTMENT_CODES.approve)), { approve: false, reject: false });
    assert.deepEqual(adjustmentActions('REJECTED', holding(ADJUSTMENT_CODES.approve)), { approve: false, reject: false });
  });

  it('checks codes that exist in docs/rbac.json, and a Sub Warehouse Admin cannot approve', () => {
    const doc = JSON.parse(readFileSync(new URL('../../../docs/rbac.json', import.meta.url), 'utf8')) as {
      permissions: { code: string; grants: Record<string, string> }[];
    };
    const find = (code: string) => doc.permissions.find((p) => p.code === code);
    assert.equal(find(ADJUSTMENT_CODES.create)?.grants['SUB_WH_ADMIN'], 'own');
    assert.equal(find(ADJUSTMENT_CODES.approve)?.grants['SUB_WH_ADMIN'], 'none');
  });

  it('says why a self-approval was refused', () => {
    assert.match(S.problem('SELF_APPROVAL_FORBIDDEN', 'x'), /another admin/);
    assert.equal(S.problem('SOMETHING_NEW', 'fallback'), 'fallback');
  });
});

describe('BR-37: adjustment request', () => {
  it('signs a removal and an addition as a kg string', () => {
    assert.deepEqual(buildCreateAdjustmentBody(draft({ reason: '  Crushed crate ' })), {
      ok: true,
      body: { batchId: 'b1', adjustmentType: 'DAMAGE', qtyDeltaKg: '-2.500', reason: 'Crushed crate' },
    });
    const add = buildCreateAdjustmentBody(draft({ type: 'COUNT_CORRECTION', direction: 'add', qtyText: '0.1' }));
    assert.equal(add.ok && add.body.qtyDeltaKg, '0.100');
  });

  it('lets only a count correction add stock', () => {
    assert.deepEqual(directionsFor('COUNT_CORRECTION'), ['remove', 'add']);
    for (const type of ['DAMAGE', 'SHRINKAGE', 'EXPIRY'] as const) assert.deepEqual(directionsFor(type), ['remove']);
    assert.equal(errorOf(draft({ direction: 'add' })), 'DIRECTION_NOT_ALLOWED');
  });

  it('names the first problem', () => {
    assert.equal(errorOf(draft({ batchId: '' })), 'BATCH_REQUIRED');
    for (const qtyText of ['', '0', '-1', '1.2345', 'abc']) assert.equal(errorOf(draft({ qtyText })), 'QTY_INVALID');
    assert.equal(errorOf(draft({ qtyText: '10.001' })), 'QTY_ABOVE_AVAILABLE');
    assert.equal(errorOf(draft({ reason: ' abcd ' })), 'REASON_TOO_SHORT');
    assert.equal(errorOf(draft({ reason: 'x'.repeat(501) })), 'REASON_TOO_LONG');
  });

  it('does not cap an addition, or a removal whose balance is unknown', () => {
    assert.equal(errorOf(draft({ type: 'COUNT_CORRECTION', direction: 'add', qtyText: '99' })), 'ok');
    assert.equal(errorOf(draft({ qtyText: '99', availableGrams: null })), 'ok');
  });

  it('maps a batch to an option, keeping an unknown balance unknown', () => {
    assert.deepEqual(
      toAdjustmentBatchOption({ id: 'b1', batchCode: 'B-001', cropName: 'Carrot', grade: 'GRADE_2', qtyAvailableKg: '12.500', storageLocation: 'Rack 1' }),
      { id: 'b1', batchCode: 'B-001', productLabel: 'Carrot · Grade 2', storageLocation: 'Rack 1', availableGrams: 12_500 },
    );
    assert.equal(toAdjustmentBatchOption({ id: 'b1', batchCode: 'B', grade: 'GRADE_1' }).availableGrams, null);
  });

  it('accepts a reject reason of 1 to 500 characters', () => {
    assert.equal(rejectReasonOf('  no '), 'no');
    assert.equal(rejectReasonOf('   '), null);
    assert.equal(rejectReasonOf('x'.repeat(501)), null);
  });
});

describe('BR-37b: deciding an adjustment', () => {
  const approved = dto({ status: 'APPROVED' });
  const fail = (error: unknown) => () => Promise.reject(error);
  const read = (value: StockAdjustmentDto) => () => Promise.resolve(value);
  const problem = (status: number, code: string) => ({ problem: { status, code } });

  it('returns the server answer', async () => {
    assert.deepEqual(await performDecision('APPROVED', { post: read(approved), current: fail('unused') }), { kind: 'done', dto: approved });
  });

  it('re-reads after an unknown outcome and accepts a decision that landed', async () => {
    assert.deepEqual(await performDecision('APPROVED', { post: fail({ status: 0 }), current: read(approved) }), { kind: 'done', dto: approved });
  });

  it('stays unknown when the re-read shows PENDING or fails', async () => {
    const lost = { status: 502 };
    assert.deepEqual(await performDecision('APPROVED', { post: fail(lost), current: read(dto()) }), { kind: 'failed', error: lost, unknown: true, current: dto() });
    assert.deepEqual(await performDecision('APPROVED', { post: fail(lost), current: fail('down') }), { kind: 'failed', error: lost, unknown: true, current: null });
  });

  it('shows what was decided after INVALID_STATE_TRANSITION, without claiming the decision', async () => {
    const err = problem(409, 'INVALID_STATE_TRANSITION');
    assert.deepEqual(await performDecision('APPROVED', { post: fail(err), current: read(approved) }), { kind: 'failed', error: err, unknown: false, current: approved });
  });

  it('does not re-read a plain refusal such as SELF_APPROVAL_FORBIDDEN', async () => {
    let reads = 0;
    const err = problem(403, 'SELF_APPROVAL_FORBIDDEN');
    const current = () => { reads += 1; return Promise.resolve(dto()); };
    assert.deepEqual(await performDecision('REJECTED', { post: fail(err), current }), { kind: 'failed', error: err, unknown: false, current: null });
    assert.equal(reads, 0);
  });
});

describe('"Adjust Stock" on a batch opens the request with that batch (mobile M3S05 -> M3S13)', () => {
  const id = '3f2a9c1b-0000-4000-8000-000000000001';
  it('reads a uuid from ?batchId= and ignores anything else', () => {
    assert.equal(presetBatchId(id), id);
    assert.equal(presetBatchId(` ${id} `), id);
    assert.equal(presetBatchId('../warehouses'), '');
    assert.equal(presetBatchId(''), '');
    assert.equal(presetBatchId(null), '');
  });
  it('selects the batch when it is loaded, and otherwise reads it by id', () => {
    assert.equal(presetBatchStep(id, [{ id: 'other' }, { id }]), 'select');
    assert.equal(presetBatchStep(id, [{ id: 'other' }]), 'fetch');
    assert.equal(presetBatchStep('', [{ id }]), 'none');
  });
  it('words the button as mobile does', () => {
    const strings: Readonly<Record<string, unknown>> = S;
    assert.equal(strings['ADJUST_STOCK'], 'Adjust Stock');
  });
});
