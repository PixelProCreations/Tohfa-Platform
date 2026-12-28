/**
 * Inter-warehouse transfers wired to the real API (docs/openapi.yaml /warehouse-transfers, BR-102,
 * BR-126). Mirrors the Super Admin mobile mapping (apps/mobile roles/admin/screens/warehouse/transfers/mappers.ts).
 * Run with `npm run test:unit`.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FILTER_STATUSES,
  STATUS_BADGE,
  TRANSFER_CODES,
  buildCreateBody,
  buildReceiveBody,
  cancelReasonOf,
  gramsToKgString,
  listQueryParams,
  makeWarehouseNameOf,
  nextAttemptKey,
  problemCode,
  toBatchOptions,
  toTransferDetail,
  toTransferRow,
  transferActions,
  transferTimeline,
  type TransferDto,
  type TransferLineDto,
} from '../src/app/features/transfers/transfers.logic';

const NAME = makeWarehouseNameOf([{ id: 'w1', name: 'Ooty' }, { id: 'w2', name: 'Coonoor' }], 'Another warehouse');

function line(partial: Partial<TransferLineDto> = {}): TransferLineDto {
  return {
    id: 'l1',
    batchId: 'b1',
    batchCode: 'B-001',
    cropId: 'c1',
    grade: 'GRADE_1',
    qtySentKg: '12.500',
    qtyReceivedKg: null,
    varianceKg: null,
    costPerKg: '40.00',
    lineValue: '500.00',
    destBatchId: null,
    ...partial,
  };
}

function dto(partial: Partial<TransferDto> = {}): TransferDto {
  return {
    id: 't1',
    transferNumber: 'TRF-000001',
    receiptNumber: null,
    fromWarehouseId: 'w1',
    toWarehouseId: 'w2',
    status: 'PENDING_APPROVAL',
    totalValue: '60000.00',
    hasUnvaluedLines: false,
    requiresApproval: true,
    hasDiscrepancy: false,
    vehicleNumber: null,
    notes: null,
    receiptNote: null,
    cancelReason: null,
    initiatedBy: 'u1',
    initiatedByName: 'Asha',
    approvedBy: null,
    approvedAt: null,
    dispatchedAt: null,
    receivedBy: null,
    receivedAt: null,
    cancelledBy: null,
    cancelledAt: null,
    createdAt: '2026-10-12T10:24:00.000Z',
    updatedAt: null,
    lines: [line()],
    ...partial,
  };
}

const ALL = (): boolean => true;
const NONE = (): boolean => false;
const only =
  (code: string) =>
  (c: string): boolean =>
    c === code;

describe('status vocabulary', () => {
  it('uses the API statuses, not the old mock CREATED/ARRIVED', () => {
    assert.deepEqual([...FILTER_STATUSES], ['PENDING_APPROVAL', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED']);
    assert.equal(STATUS_BADGE.PENDING_APPROVAL, 'tohfa-badge-warning');
    assert.equal(STATUS_BADGE.IN_TRANSIT, 'tohfa-badge-info');
    assert.equal(STATUS_BADGE.RECEIVED, 'tohfa-badge-success');
    assert.equal(STATUS_BADGE.CANCELLED, 'tohfa-badge-neutral');
  });
});

describe('per-action permission gating (BR-26, BR-102)', () => {
  it('approve needs transfer.high_value.approve and PENDING_APPROVAL', () => {
    assert.equal(transferActions('PENDING_APPROVAL', only(TRANSFER_CODES.approve)).approve, true);
    assert.equal(transferActions('PENDING_APPROVAL', NONE).approve, false);
    assert.equal(transferActions('IN_TRANSIT', ALL).approve, false);
  });

  it('cancel needs transfer.inter_warehouse.initiate and PENDING_APPROVAL only', () => {
    assert.equal(transferActions('PENDING_APPROVAL', only(TRANSFER_CODES.initiate)).cancel, true);
    assert.equal(transferActions('PENDING_APPROVAL', only(TRANSFER_CODES.receive)).cancel, false);
    assert.equal(transferActions('IN_TRANSIT', ALL).cancel, false);
    assert.equal(transferActions('RECEIVED', ALL).cancel, false);
  });

  it('receive needs transfer.inter_warehouse.receive and IN_TRANSIT only', () => {
    assert.equal(transferActions('IN_TRANSIT', only(TRANSFER_CODES.receive)).receive, true);
    assert.equal(transferActions('IN_TRANSIT', only(TRANSFER_CODES.initiate)).receive, false);
    assert.equal(transferActions('PENDING_APPROVAL', ALL).receive, false);
    assert.equal(transferActions('CANCELLED', ALL).receive, false);
  });
});

describe('list query', () => {
  it('sends only the filters the API knows', () => {
    assert.deepEqual(listQueryParams({ status: '', warehouseId: '', direction: '' }, 1, 10), { page: '1', pageSize: '10' });
    assert.deepEqual(listQueryParams({ status: 'IN_TRANSIT', warehouseId: 'w1', direction: 'INBOUND' }, 2, 10), {
      status: 'IN_TRANSIT',
      warehouseId: 'w1',
      direction: 'INBOUND',
      page: '2',
      pageSize: '10',
    });
  });

  it('drops a direction that has no warehouse (the server answers 422)', () => {
    assert.deepEqual(listQueryParams({ status: '', warehouseId: '', direction: 'OUTBOUND' }, 1, 10), { page: '1', pageSize: '10' });
  });
});

describe('mapping', () => {
  it('maps a list header with warehouse names, money as text and a fallback for unreadable warehouses', () => {
    const row = toTransferRow(dto({ toWarehouseId: 'unknown' }), NAME);
    assert.equal(row.transferNumber, 'TRF-000001');
    assert.equal(row.fromWarehouseName, 'Ooty');
    assert.equal(row.toWarehouseName, 'Another warehouse');
    assert.equal(row.totalValue, '₹60,000');
    assert.equal(row.initiatedByName, 'Asha');
  });

  it('maps lines to integer grams, with received and variance null until received', () => {
    const d = toTransferDetail(dto(), NAME);
    assert.equal(d.lines[0]?.sentGrams, 12500);
    assert.equal(d.lines[0]?.receivedGrams, null);
    assert.equal(d.sentGrams, 12500);
    const received = toTransferDetail(
      dto({ status: 'RECEIVED', lines: [line({ qtyReceivedKg: '12.000', varianceKg: '-0.500' })] }),
      NAME,
    );
    assert.equal(received.lines[0]?.receivedGrams, 12000);
    assert.equal(received.lines[0]?.varianceGrams, -500);
    assert.equal(received.receivedGrams, 12000);
  });
});

describe('timeline', () => {
  it('lists only events the API stamped, newest first, with the initiator named', () => {
    const events = transferTimeline(
      dto({
        status: 'IN_TRANSIT',
        approvedAt: '2026-10-12T11:00:00.000Z',
        dispatchedAt: '2026-10-12T11:00:00.000Z',
      }),
    );
    assert.deepEqual(
      events.map((e) => e.kind),
      ['DISPATCHED', 'APPROVED', 'CREATED'],
    );
    assert.equal(events[2]?.actorName, 'Asha');
  });

  it('a cancelled transfer shows created then cancelled', () => {
    const events = transferTimeline(dto({ status: 'CANCELLED', cancelledAt: '2026-10-13T09:00:00.000Z' }));
    assert.deepEqual(
      events.map((e) => e.kind),
      ['CANCELLED', 'CREATED'],
    );
  });
});

describe('create body (BR-102)', () => {
  const draft = { fromWarehouseId: 'w1', toWarehouseId: 'w2', batchId: 'b1', qtyText: '12.5', availableGrams: 20000, vehicleNumber: '', notes: '' };

  it('builds a one-line body with a 3-decimal kg string and omits empty optional fields', () => {
    assert.deepEqual(buildCreateBody(draft), {
      ok: true,
      body: { fromWarehouseId: 'w1', toWarehouseId: 'w2', lines: [{ batchId: 'b1', qtyKg: '12.500' }] },
    });
  });

  it('includes trimmed vehicle number and notes when given', () => {
    const r = buildCreateBody({ ...draft, vehicleNumber: ' TN 01 AB 1234 ', notes: ' rebalancing ' });
    assert.ok(r.ok);
    if (r.ok) {
      assert.equal(r.body.vehicleNumber, 'TN 01 AB 1234');
      assert.equal(r.body.notes, 'rebalancing');
    }
  });

  it('refuses what the server would 422', () => {
    const err = (p: Partial<typeof draft>) => {
      const r = buildCreateBody({ ...draft, ...p });
      return r.ok ? null : r.error;
    };
    assert.equal(err({ fromWarehouseId: '' }), 'SOURCE_REQUIRED');
    assert.equal(err({ toWarehouseId: '' }), 'DESTINATION_REQUIRED');
    assert.equal(err({ toWarehouseId: 'w1' }), 'SAME_WAREHOUSE');
    assert.equal(err({ batchId: '' }), 'BATCH_REQUIRED');
    assert.equal(err({ qtyText: '' }), 'QTY_INVALID');
    assert.equal(err({ qtyText: '0' }), 'QTY_INVALID');
    assert.equal(err({ qtyText: '1.2345' }), 'QTY_INVALID');
    assert.equal(err({ qtyText: '20.001' }), 'QTY_ABOVE_AVAILABLE');
    assert.equal(err({ vehicleNumber: 'x'.repeat(21) }), 'VEHICLE_TOO_LONG');
    assert.equal(err({ notes: 'x'.repeat(1001) }), 'NOTES_TOO_LONG');
  });

  it('gramsToKgString never goes through a float', () => {
    assert.equal(gramsToKgString(12500), '12.500');
    assert.equal(gramsToKgString(1), '0.001');
    assert.equal(gramsToKgString(1234567), '1234.567');
  });
});

describe('batch options', () => {
  it('keeps only ACTIVE batches with stock on the shelf', () => {
    const base = { warehouseId: 'w1', cropId: 'c', receivedOn: '2026-01-01' } as const;
    const opts = toBatchOptions([
      { ...base, id: 'a', batchCode: 'A', cropName: 'Tomato', grade: 'GRADE_1', status: 'ACTIVE', qtyAvailableKg: '10.000' },
      { ...base, id: 'b', batchCode: 'B', grade: 'GRADE_2', status: 'DEPLETED', qtyAvailableKg: '0.000' },
      { ...base, id: 'c', batchCode: 'C', grade: 'GRADE_2', status: 'ACTIVE', qtyAvailableKg: '0.000' },
      { ...base, id: 'd', batchCode: 'D', grade: 'GRADE_2', status: 'EXPIRED', qtyAvailableKg: '5.000' },
    ]);
    assert.deepEqual(
      opts.map((o) => [o.batchId, o.availableGrams]),
      [['a', 10000]],
    );
    assert.equal(opts[0]?.cropName, 'Tomato');
  });
});

describe('receive body (BR-102, BR-126)', () => {
  const lines = toTransferDetail(
    dto({ status: 'IN_TRANSIT', lines: [line({ id: 'l1' }), line({ id: 'l2', qtySentKg: '3.000' })] }),
    NAME,
  ).lines;

  it('covers every line exactly once and needs no note when nothing is short', () => {
    const r = buildReceiveBody(lines, { l1: '12.5', l2: '3' }, '');
    assert.deepEqual(r, {
      ok: true,
      shortGrams: 0,
      body: {
        lines: [
          { itemId: 'l1', qtyReceivedKg: '12.500' },
          { itemId: 'l2', qtyReceivedKg: '3.000' },
        ],
      },
    });
  });

  it('requires a receipt note when any line is short', () => {
    const r = buildReceiveBody(lines, { l1: '12', l2: '3' }, '  ');
    assert.deepEqual(r, { ok: false, error: 'NOTE_REQUIRED' });
    const ok = buildReceiveBody(lines, { l1: '12', l2: '3' }, ' two crates bruised ');
    assert.ok(ok.ok);
    if (ok.ok) {
      assert.equal(ok.shortGrams, 500);
      assert.equal(ok.body.receiptNote, 'two crates bruised');
    }
  });

  it('refuses a quantity above what was sent, or one that is not a quantity', () => {
    assert.deepEqual(buildReceiveBody(lines, { l1: '12.501', l2: '3' }, ''), { ok: false, error: 'QTY_ABOVE_SENT', lineId: 'l1' });
    assert.deepEqual(buildReceiveBody(lines, { l1: '', l2: '3' }, ''), { ok: false, error: 'QTY_INVALID', lineId: 'l1' });
    assert.deepEqual(buildReceiveBody(lines, { l1: '-1', l2: '3' }, ''), { ok: false, error: 'QTY_INVALID', lineId: 'l1' });
  });
});

describe('cancel reason', () => {
  it('accepts 1-500 characters after trimming', () => {
    assert.equal(cancelReasonOf('  wrong batch '), 'wrong batch');
    assert.equal(cancelReasonOf('   '), null);
    assert.equal(cancelReasonOf('x'.repeat(501)), null);
    assert.equal(cancelReasonOf('x'.repeat(500)), 'x'.repeat(500));
  });
});

describe('Idempotency-Key per attempt (CLAUDE.md 2.4)', () => {
  it('reuses the key on a retry of the same body and mints a new one when the body changes', () => {
    let n = 0;
    const mint = (): string => `k${(n += 1)}`;
    const first = nextAttemptKey(null, 'body-a', mint);
    assert.deepEqual(first, { key: 'k1', fingerprint: 'body-a' });
    assert.deepEqual(nextAttemptKey(first, 'body-a', mint), first);
    assert.deepEqual(nextAttemptKey(first, 'body-b', mint), { key: 'k2', fingerprint: 'body-b' });
  });
});

describe('problem code', () => {
  it('reads the domain code off an ApiError-shaped value', () => {
    assert.equal(problemCode({ problem: { code: 'STOCK_UNAVAILABLE' } }), 'STOCK_UNAVAILABLE');
    assert.equal(problemCode(new Error('x')), null);
    assert.equal(problemCode(null), null);
  });
});
