/**
 * Pure logic behind the Accounts & Finance dues, payout batch wizard, payout list and transactions
 * screens (designs 39–43, 57–60). Run with `pnpm test:unit`.
 *
 * Money is integer paise throughout (root CLAUDE.md §2.2); every total below is asserted in paise.
 * The API enforces BR-31 independently — these tests pin the client mirror and the mock data the
 * screens are drawn from.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fromPaise, type Money } from '@tohfa/shared-types';
import {
  batchCounts,
  batchSummary,
  detailSummary,
  dueRoute,
  eligibleKpis,
  farmerRoute,
  filterBatches,
  filterDues,
  filterEligible,
  filterTxns,
  formatDateTime,
  formatRupees,
  pageRange,
  pageRows,
  requiresSaApproval,
  selectedRows,
  toggleAll,
  toggleSelection,
  txnCounts,
  txnRoute,
  txnTotals,
  duesMeta,
  type BatchRow,
  type DueRow,
  type EligiblePayout,
  type TxnRow,
} from '../src/app/features/payout-batches/payout-batches.logic';
import {
  MOCK_BATCHES,
  MOCK_DRAFT_SELECTION,
  MOCK_DUAL_APPROVAL_THRESHOLD,
  MOCK_DUES,
  MOCK_ELIGIBLE,
  MOCK_TXNS,
  mockBatchDetail,
} from '../src/app/features/payout-batches/payout-batches.mock';

const rs = (rupees: number): Money => fromPaise(rupees * 100);

function eligible(partial: Partial<EligiblePayout>): EligiblePayout {
  return {
    id: 'PY-1',
    farmerName: 'Kumar Farm',
    farmerCode: 'FMR-00124',
    purchaseOrder: 'PO-2026-0038',
    bankAccountMask: '***9876',
    amount: rs(100),
    route: 'READY_FOR_PAYMENT',
    eligible: true,
    ...partial,
  };
}

describe('money display', () => {
  it('formats whole rupees with Indian grouping and no float maths', () => {
    assert.equal(formatRupees(rs(154300)), '₹1,54,300');
    assert.equal(formatRupees(rs(18500)), '₹18,500');
    assert.equal(formatRupees(fromPaise(3245000), true), '₹32,450.00');
    assert.equal(formatRupees(fromPaise(1050)), '₹10.50', 'paise are never dropped');
  });

  it('formats IST timestamps as the designs draw them', () => {
    assert.equal(formatDateTime('2026-11-18T15:52:00+05:30'), '18 Nov 2026, 03:52 PM');
    assert.equal(formatDateTime('2026-10-09T11:05:00+05:30', false), '09 Oct 2026 11:05 AM');
    assert.equal(formatDateTime('2026-10-09T00:10:00+05:30'), '09 Oct 2026, 12:10 AM');
    assert.equal(formatDateTime(null), '–');
  });
});

describe('BR-31 dual approval mirror', () => {
  it('BR-31: a payout above the configured threshold requires Super Admin approval', () => {
    const threshold = rs(10000);
    assert.equal(requiresSaApproval(rs(10001), threshold), true);
    assert.equal(requiresSaApproval(fromPaise(1000001), threshold), true);
  });

  it('BR-31: a payout of exactly the threshold or less is processed directly', () => {
    const threshold = rs(10000);
    assert.equal(requiresSaApproval(rs(10000), threshold), false);
    assert.equal(requiresSaApproval(rs(9800), threshold), false);
  });

  it('BR-31: every generated eligible payout is routed by the threshold', () => {
    // Rows copied from the designs keep the route the design draws (see the mock header); every
    // other row must agree with BR-31.
    for (const row of MOCK_ELIGIBLE.filter((r) => !r.fromDesign)) {
      const expected = requiresSaApproval(row.amount, MOCK_DUAL_APPROVAL_THRESHOLD) ? 'SA_APPROVAL_REQUIRED' : 'READY_FOR_PAYMENT';
      assert.equal(row.route, expected, row.id);
    }
  });
});

describe('batch selection (design 39)', () => {
  const rows = [
    eligible({ id: 'A', amount: rs(18500), route: 'SA_APPROVAL_REQUIRED' }),
    eligible({ id: 'B', amount: rs(9800) }),
    eligible({ id: 'C', amount: rs(6200), farmerName: 'Rajesh Farm' }),
  ];

  it('toggles one payout in and out, keeping selection order', () => {
    assert.deepEqual(toggleSelection(['B'], 'A'), ['B', 'A']);
    assert.deepEqual(toggleSelection(['B', 'A'], 'B'), ['A']);
  });

  it('select-all adds every visible row, and clears them when all are already selected', () => {
    assert.deepEqual(toggleAll(['B'], ['A', 'B', 'C']), ['B', 'A', 'C']);
    assert.deepEqual(toggleAll(['A', 'B', 'C', 'X'], ['A', 'B', 'C']), ['X']);
  });

  it('summarises the selection in integer paise', () => {
    const s = batchSummary(rows, ['A', 'B']);
    assert.deepEqual(s, { selectedFarmers: 2, totalPaise: 2830000, requiresSa: 1, direct: 1 });
    assert.deepEqual(batchSummary(rows, []), { selectedFarmers: 0, totalPaise: 0, requiresSa: 0, direct: 0 });
  });

  it('ignores selected ids that are no longer eligible rows', () => {
    assert.equal(batchSummary(rows, ['A', 'GONE']).selectedFarmers, 1);
  });

  it('returns the selected rows in selection order', () => {
    assert.deepEqual(selectedRows(rows, ['C', 'A']).map((r) => r.id), ['C', 'A']);
  });

  it('filters eligible rows by search text and route', () => {
    assert.deepEqual(filterEligible(rows, 'rajesh', '').map((r) => r.id), ['C']);
    assert.deepEqual(filterEligible(rows, '', 'SA_APPROVAL_REQUIRED').map((r) => r.id), ['A']);
    assert.deepEqual(filterEligible(rows, 'py', '').length, 0, 'ids A/B/C do not contain py');
    assert.equal(filterEligible([...rows, eligible({ id: 'N', eligible: false })], '', '').length, 3, 'not-eligible rows are never offered');
  });

  it('computes the step-1 KPI tiles', () => {
    const kpi = eligibleKpis([...rows, eligible({ id: 'N', eligible: false, amount: rs(500) })]);
    assert.deepEqual(kpi, { eligibleFarmers: 3, totalPayablePaise: 3450000, needsSa: 1, notEligible: 1 });
  });
});

describe('mock data matches the designs', () => {
  it('design 39: 58 eligible farmers, ₹6,32,200 payable, 12 need SA approval, 4 not eligible', () => {
    assert.deepEqual(eligibleKpis(MOCK_ELIGIBLE), {
      eligibleFarmers: 58,
      totalPayablePaise: 63220000,
      needsSa: 12,
      notEligible: 4,
    });
  });

  it('design 39/40: the draft batch is 12 farmers, ₹1,54,300, 3 SA approval, 9 direct', () => {
    assert.deepEqual(batchSummary(MOCK_ELIGIBLE, MOCK_DRAFT_SELECTION), {
      selectedFarmers: 12,
      totalPaise: 15430000,
      requiresSa: 3,
      direct: 9,
    });
  });

  it('design 40: the selected farmers start Kumar Farm, Suseela Devi Farm house, Kumaran farming', () => {
    const names = selectedRows(MOCK_ELIGIBLE, MOCK_DRAFT_SELECTION).map((r) => r.farmerName);
    assert.deepEqual(names.slice(0, 6), [
      'Kumar Farm',
      'Suseela Devi Farm house',
      'Kumaran farming',
      'Lakshmi Farm house',
      'Ramesh Farm',
      'Selvi Farm house',
    ]);
  });

  it('design 57: 8 payouts and 3 unrequested dues', () => {
    assert.deepEqual(duesMeta(MOCK_DUES), { payouts: 8, unrequested: 3 });
  });

  it('design 59: 142 batches (124 completed, 6 processing, 8 awaiting, 4 failed) among 286 rows', () => {
    assert.equal(MOCK_BATCHES.length, 286);
    assert.deepEqual(batchCounts(MOCK_BATCHES), { ALL: 142, COMPLETED: 124, PROCESSING: 6, AWAITING_APPROVAL: 8, FAILED: 4 });
  });

  it('design 60: 286 transactions and the four payout totals', () => {
    assert.deepEqual(txnCounts(MOCK_TXNS), { ALL: 286, SETTLED: 254, PROCESSING: 8, AWAITING_APPROVAL: 18, FAILED: 6 });
    assert.deepEqual(txnTotals(MOCK_TXNS), {
      totalPaise: 362490000,
      settledPaise: 321060000,
      processingPaise: 15430000,
      awaitingPaise: 26000000,
    });
  });

  it('design 58: a batch detail has as many farmers as the batch, summing to its total', () => {
    for (const batch of MOCK_BATCHES.filter((b) => b.kind === 'BATCH').slice(0, 20)) {
      const detail = mockBatchDetail(batch.id);
      assert.ok(detail, batch.id);
      const s = detailSummary(detail);
      assert.equal(s.selectedFarmers, batch.totalFarmers, batch.id);
      assert.equal(s.totalPaise, Number(batch.amount.replace('.', '')), batch.id);
    }
    assert.equal(mockBatchDetail('nope'), null);
  });
});

describe('dues list (design 57)', () => {
  const due = (partial: Partial<DueRow>): DueRow => ({
    id: 'PY-1',
    kind: 'SINGLE',
    farmerName: 'Kumar Farm',
    farmerCode: 'FMR-00124',
    purchaseOrder: 'PO-2026-0038',
    amount: rs(100),
    bankVerification: 'BANK_VERIFIED',
    status: 'READY_FOR_PAYMENT',
    requested: true,
    batchId: null,
    ...partial,
  });

  it('routes each row by its status, per the route contract', () => {
    assert.deepEqual(dueRoute(due({ id: 'PY-0038' })), ['/payouts/request', 'PY-0038']);
    assert.deepEqual(dueRoute(due({ id: 'PY-0024', status: 'SA_APPROVAL_REQUIRED' })), ['/payouts/request', 'PY-0024', 'review']);
    assert.deepEqual(dueRoute(due({ id: 'PY-0002', status: 'INDIVIDUAL_PAYMENT' })), ['/payouts/request', 'PY-0002', 'settled']);
    assert.deepEqual(dueRoute(due({ id: 'PY-0037', status: 'FAILED' })), ['/payouts/request', 'PY-0037', 'failure']);
    assert.deepEqual(dueRoute(due({ id: 'BPY-0023', kind: 'BULK', status: 'BULK_PROCESSING', batchId: 'bat-0001' })), ['/payouts/batches', 'bat-0001']);
  });

  it('filters by search, status and unrequested-only', () => {
    const rows = [due({ id: 'PY-1' }), due({ id: 'PY-2', farmerName: 'Rajan Farming', status: 'SA_APPROVAL_REQUIRED' }), due({ id: 'PY-3', requested: false })];
    assert.deepEqual(filterDues(rows, { query: 'rajan', status: '', unrequestedOnly: false }).map((r) => r.id), ['PY-2']);
    assert.deepEqual(filterDues(rows, { query: '', status: 'SA_APPROVAL_REQUIRED', unrequestedOnly: false }).map((r) => r.id), ['PY-2']);
    assert.deepEqual(filterDues(rows, { query: '', status: '', unrequestedOnly: true }).map((r) => r.id), ['PY-3']);
    assert.deepEqual(duesMeta(rows), { payouts: 2, unrequested: 1 });
  });
});

describe('payout list and transactions (designs 59, 60)', () => {
  const batch = (partial: Partial<BatchRow>): BatchRow => ({
    id: 'b1',
    kind: 'BATCH',
    batchNumber: 'BAT-2026-0028',
    farmerName: null,
    farmerCode: null,
    payoutId: null,
    totalFarmers: 12,
    amount: rs(1000),
    settlementAt: '2026-11-12T17:40:00+05:30',
    createdBy: 'Super admin',
    method: 'BANK_TRANSFER',
    status: 'COMPLETED',
    ...partial,
  });

  it('the All tab includes single-farmer payouts; status tabs are batches only; Completed includes Settled', () => {
    const rows = [
      batch({ id: 'b1' }),
      batch({ id: 'b2', status: 'SETTLED' }),
      batch({ id: 's1', kind: 'SINGLE', status: 'SETTLED', farmerName: 'Suseela Devi' }),
      batch({ id: 'b3', status: 'FAILED' }),
    ];
    const base = { query: '', dateFrom: '', dateTo: '', method: '' as const };
    assert.equal(filterBatches(rows, { ...base, tab: 'ALL' }).length, 4);
    assert.deepEqual(filterBatches(rows, { ...base, tab: 'COMPLETED' }).map((r) => r.id), ['b1', 'b2']);
    assert.deepEqual(filterBatches(rows, { ...base, tab: 'FAILED' }).map((r) => r.id), ['b3']);
    assert.deepEqual(filterBatches(rows, { ...base, tab: 'ALL', query: 'suseela' }).map((r) => r.id), ['s1']);
    assert.deepEqual(batchCounts(rows), { ALL: 3, COMPLETED: 2, PROCESSING: 0, AWAITING_APPROVAL: 0, FAILED: 1 });
  });

  it('filters batches by an inclusive IST date range and payment method', () => {
    const rows = [
      batch({ id: 'a', settlementAt: '2026-11-08T17:40:00+05:30' }),
      batch({ id: 'b', settlementAt: '2026-11-10T23:59:00+05:30', method: 'BANK_TRANSFER_API' }),
      batch({ id: 'c', settlementAt: '2026-11-11T00:01:00+05:30' }),
    ];
    const f = { tab: 'ALL' as const, query: '', method: '' as const };
    assert.deepEqual(filterBatches(rows, { ...f, dateFrom: '2026-11-09', dateTo: '2026-11-10' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterBatches(rows, { ...f, dateFrom: '', dateTo: '', method: 'BANK_TRANSFER' }).map((r) => r.id), ['a', 'c']);
  });

  const txn = (partial: Partial<TxnRow>): TxnRow => ({
    id: 't1',
    payoutId: 'PY-0002',
    farmerName: 'Ramesh Kumar',
    farmerCode: 'FMR-00124',
    purchaseOrder: 'PO-2026-0038',
    txnNumber: 'TXN78543021',
    settlementRef: 'SET-2026-00156',
    method: 'BANK_TRANSFER_API',
    amount: rs(18500),
    status: 'SETTLED',
    settledAt: '2026-10-09T11:05:00+05:30',
    ...partial,
  });

  it('totals exclude failed transactions', () => {
    const rows = [txn({ amount: rs(100) }), txn({ status: 'FAILED', amount: rs(50) }), txn({ status: 'PROCESSING', amount: rs(20) })];
    assert.deepEqual(txnTotals(rows), { totalPaise: 12000, settledPaise: 10000, processingPaise: 2000, awaitingPaise: 0 });
  });

  it('filters transactions by tab and by transaction number, FMR id, settlement ref or PO', () => {
    const rows = [txn({ id: 'a' }), txn({ id: 'b', status: 'FAILED', txnNumber: 'TXN1', settlementRef: 'SET-9', purchaseOrder: 'PO-9', farmerCode: 'FMR-9' })];
    const f = { tab: 'ALL' as const, dateFrom: '', dateTo: '', method: '' as const };
    assert.deepEqual(filterTxns(rows, { ...f, query: 'set-9' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterTxns(rows, { ...f, query: 'fmr-9' }).map((r) => r.id), ['b']);
    assert.deepEqual(filterTxns(rows, { ...f, tab: 'SETTLED', query: '' }).map((r) => r.id), ['a']);
  });

  it('routes a transaction to the payout screen for its status', () => {
    assert.deepEqual(txnRoute(txn({})), ['/payouts/request', 'PY-0002', 'settled']);
    assert.deepEqual(txnRoute(txn({ status: 'FAILED' })), ['/payouts/request', 'PY-0002', 'failure']);
    assert.deepEqual(txnRoute(txn({ status: 'AWAITING_APPROVAL' })), ['/payouts/request', 'PY-0002', 'review']);
    assert.deepEqual(txnRoute(txn({ status: 'PROCESSING' })), ['/payouts/request', 'PY-0002', 'processing']);
  });

  it('routes a batch farmer to the payout screen for its status', () => {
    const f = { payoutId: 'PY-1', farmerName: 'x', farmerCode: 'y', purchaseOrder: 'z', amount: rs(1), route: 'READY_FOR_PAYMENT' as const };
    assert.deepEqual(farmerRoute({ ...f, status: 'COMPLETED' }), ['/payouts/request', 'PY-1', 'settled']);
    assert.deepEqual(farmerRoute({ ...f, status: 'PENDING' }), ['/payouts/request', 'PY-1']);
    assert.deepEqual(farmerRoute({ ...f, status: 'PENDING', route: 'SA_APPROVAL_REQUIRED' }), ['/payouts/request', 'PY-1', 'review']);
    assert.deepEqual(farmerRoute({ ...f, status: 'FAILED' }), ['/payouts/request', 'PY-1', 'failure']);
  });
});

describe('paging', () => {
  it('slices a page and reports its range', () => {
    const rows = Array.from({ length: 286 }, (_, i) => i);
    assert.deepEqual(pageRows(rows, 1, 8), [0, 1, 2, 3, 4, 5, 6, 7]);
    assert.deepEqual(pageRows(rows, 36, 8), [280, 281, 282, 283, 284, 285]);
    assert.deepEqual(pageRange(1, 8, 286), { first: 1, last: 8, lastPage: 36 });
    assert.deepEqual(pageRange(36, 8, 286), { first: 281, last: 286, lastPage: 36 });
    assert.deepEqual(pageRange(1, 8, 0), { first: 0, last: 0, lastPage: 1 });
  });
});
