/**
 * MOCK DATA for Accounts & Finance dues, payout batches, payout list and transactions
 * (designs 39–43, 57–60). Served only through PayoutBatchesService, so reconnecting the API is a
 * change to that one file.
 *
 * The rows each design draws are reproduced first, verbatim (`fromDesign`). Enough further rows are
 * generated deterministically for the totals the designs print (58 eligible farmers / ₹6,32,200,
 * 286 batches, 286 transactions / ₹36,24,900 …); `test/payout-batches.logic.test.ts` pins them.
 *
 * Design rows that disagree with BR-31 (a payout above Rs 10,000 shown as "Ready for Payment":
 * PY-0024 ₹10,800 in design 39, Lakshmi Farm house ₹12,500 in designs 40/42) are kept as drawn;
 * every generated row follows BR-31 from MOCK_DUAL_APPROVAL_THRESHOLD.
 */
import { allocate, fromPaise, type Money } from '@tohfa/shared-types';
import {
  requiresSaApproval,
  type BatchDetail,
  type BatchFarmer,
  type BatchRow,
  type BatchStatus,
  type DueRow,
  type EligiblePayout,
  type FarmerPayoutStatus,
  type TxnRow,
  type TxnStatus,
} from './payout-batches.logic';

const rs = (rupees: number): Money => fromPaise(rupees * 100);

/** Mirrors `system_config` `payout_dual_approval_threshold` (BR-31). Never a constant in a screen. */
export const MOCK_DUAL_APPROVAL_THRESHOLD: Money = rs(10_000);

const FARM_NAMES = [
  'Green Valley Farm',
  'Nilgiris Organic Farm',
  'Hilltop Organics',
  'Sunrise Farm',
  'Blue Mountain Farm',
  'Coonoor Greens',
  'Kotagiri Fields',
  'Ooty Fresh Farm',
  'Tea Estate Farm',
  'Misty Hills Farm',
  'Gudalur Organics',
  'Valley Harvest',
  'Red Earth Farm',
  'Cloud Garden Farm',
  'Pine Ridge Farm',
  'Silver Oak Farm',
];
const PERSON_NAMES = ['Manikandan P', 'Vijaya Lakshmi', 'Arun Kumar', 'Meena S', 'Ravi Shankar', 'Kavitha R', 'Senthil M', 'Priya Devi'];

const pad = (n: number, width: number): string => String(n).padStart(width, '0');

/** Cyclic pick from a non-empty list (generated rows reuse the name pools). */
function pick<T>(list: readonly T[], i: number): T {
  return list[i % list.length] as T;
}

/**
 * `count` whole-rupee amounts that sum to exactly `total`, varied by `step` around the mean. The
 * last amount absorbs the rounding, so totals are exact (integer arithmetic only).
 */
function spread(count: number, total: number, step: number): number[] {
  const base = Math.floor(total / count / 100) * 100;
  const offsets = [-2, -1, 0, 1, 2].map((k) => k * step);
  const out: number[] = [];
  for (let i = 0; i < count - 1; i++) out.push(base + pick(offsets, i));
  out.push(total - out.reduce((a, b) => a + b, 0));
  return out;
}

/** Places each group's values along `len` slots at start + step·m (skipping taken slots). */
function place<T>(len: number, fill: T, groups: readonly { value: T; count: number; start: number; step: number }[]): T[] {
  const out: (T | undefined)[] = Array.from({ length: len }, () => undefined);
  for (const g of groups) {
    let placed = 0;
    let at = g.start;
    while (placed < g.count) {
      let slot = at % len;
      while (out[slot] !== undefined) slot = (slot + 1) % len;
      out[slot] = g.value;
      placed++;
      at += g.step;
    }
  }
  return out.map((v) => v ?? fill);
}

/** IST instant `hours` before a base. */
function hoursBefore(baseIso: string, hours: number): string {
  const ms = Date.parse(baseIso) - hours * 3_600_000 + 330 * 60_000;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}T${pad(d.getUTCHours(), 2)}:${pad(d.getUTCMinutes(), 2)}:00+05:30`;
}

// ---------------------------------------------------------------------------------------------
// Design 57 — Purchase Dues & Payouts
// ---------------------------------------------------------------------------------------------

/** KPI tiles of design 57 (a dues summary endpoint's figures; not derivable from the list). */
export const MOCK_DUES_SUMMARY: {
  totalOutstanding: Money;
  readyForPayment: Money;
  awaitingSaApproval: Money;
  processing: Money;
} = {
  totalOutstanding: rs(32_450),
  readyForPayment: rs(6_32_200),
  awaitingSaApproval: rs(3_16_000),
  processing: rs(1_54_300),
};

const due = (row: Omit<DueRow, 'kind' | 'batchId'> & Partial<Pick<DueRow, 'kind' | 'batchId'>>): DueRow => ({
  kind: 'SINGLE',
  batchId: null,
  ...row,
});

export const MOCK_DUES: readonly DueRow[] = [
  due({ id: 'PY-0038', farmerName: 'Selva Farm House', farmerCode: 'FMR-00124', purchaseOrder: 'PO-2026-0038', amount: rs(6_500), bankVerification: 'BANK_VERIFIED', status: 'READY_FOR_PAYMENT', requested: false }),
  due({ id: 'PY-0024', farmerName: 'Rajan Farming', farmerCode: 'FMR-00124', purchaseOrder: 'PO-2026-0038', amount: rs(10_800), bankVerification: 'BANK_VERIFIED', status: 'SA_APPROVAL_REQUIRED', requested: true }),
  due({ id: 'PY-0002', farmerName: 'Kumar Farm', farmerCode: 'FMR-00124', purchaseOrder: 'PO-2026-0038', amount: rs(18_500), bankVerification: 'COMPLETED', status: 'INDIVIDUAL_PAYMENT', requested: true }),
  due({ id: 'PY-0005', farmerName: 'Kumar village farming', farmerCode: 'FMR-00124', purchaseOrder: 'PO-2026-0038', amount: rs(9_800), bankVerification: 'COMPLETED', status: 'INDIVIDUAL_PAYMENT', requested: true }),
  due({ id: 'PY-0001', farmerName: 'Rajesh Farm', farmerCode: 'FMR-00124', purchaseOrder: 'PO-2026-0038', amount: rs(6_200), bankVerification: 'COMPLETED', status: 'INDIVIDUAL_PAYMENT', requested: true }),
  due({ id: 'PY-0081', farmerName: 'Selvi Farm house', farmerCode: 'FMR-00124', purchaseOrder: 'PO-2026-0038', amount: rs(12_500), bankVerification: 'COMPLETED', status: 'INDIVIDUAL_PAYMENT', requested: true }),
  due({ id: 'BPY-0023', kind: 'BULK', batchId: 'bat-0001', farmerName: null, farmerCode: 'DRAFT-BAT-0028', purchaseOrder: 'BPO-2026-0038', amount: rs(1_50_200), bankVerification: null, status: 'BULK_PROCESSING', requested: true }),
  // Not drawn: the rest of "8 payouts · 3 unrequested dues", including a failed payout.
  due({ id: 'PY-0037', farmerName: 'Green Valley Farm', farmerCode: 'FMR-00277', purchaseOrder: 'PO-2026-0051', amount: rs(8_400), bankVerification: 'BANK_VERIFIED', status: 'FAILED', requested: true }),
  due({ id: 'PY-0039', farmerName: 'Nilgiris Organic Farm', farmerCode: 'FMR-00288', purchaseOrder: 'PO-2026-0055', amount: rs(7_600), bankVerification: 'BANK_VERIFIED', status: 'READY_FOR_PAYMENT', requested: true }),
  due({ id: 'PY-0040', farmerName: 'Manikandan P', farmerCode: 'FMR-00177', purchaseOrder: 'PO-2026-0043', amount: rs(6_200), bankVerification: 'BANK_VERIFIED', status: 'READY_FOR_PAYMENT', requested: false }),
  due({ id: 'PY-0041', farmerName: 'Vijaya Lakshmi', farmerCode: 'FMR-00201', purchaseOrder: 'PO-2026-0045', amount: rs(4_800), bankVerification: 'BANK_VERIFIED', status: 'READY_FOR_PAYMENT', requested: false }),
];

// ---------------------------------------------------------------------------------------------
// Designs 39–43 — Create Payout Batch wizard
// ---------------------------------------------------------------------------------------------

export const MOCK_DRAFT_BATCH_NUMBER = 'DRAFT-BAT-0028';
/** Design 41's submission stamp. The mock clock: a submit in the mock is stamped with this. */
export const MOCK_SUBMITTED_AT = '2026-11-18T15:52:00+05:30';
export const MOCK_SUBMITTED_BY = 'TOHFA Admin';

export const MOCK_PAYOUT_ACCOUNT = {
  accountName: 'TOHFA Farming Pvt Ltd.',
  accountNumberMask: '*******4821',
  verified: true,
  method: 'BANK_TRANSFER' as const,
};

const MASK = '***9876';

const designRow = (
  id: string,
  farmerName: string,
  farmerCode: string,
  purchaseOrder: string,
  rupees: number,
  route: EligiblePayout['route'],
): EligiblePayout => ({ id, farmerName, farmerCode, purchaseOrder, bankAccountMask: MASK, amount: rs(rupees), route, eligible: true, fromDesign: true });

const brRow = (id: string, farmerName: string, farmerCode: string, purchaseOrder: string, rupees: number, eligible = true): EligiblePayout => ({
  id,
  farmerName,
  farmerCode,
  purchaseOrder,
  bankAccountMask: MASK,
  amount: rs(rupees),
  route: requiresSaApproval(rs(rupees), MOCK_DUAL_APPROVAL_THRESHOLD) ? 'SA_APPROVAL_REQUIRED' : 'READY_FOR_PAYMENT',
  eligible,
});

function buildEligible(): EligiblePayout[] {
  const rows: EligiblePayout[] = [
    // Design 39, in order.
    designRow('PY-0002', 'Kumar Farm', 'FMR-00124', 'PO-2026-0038', 18_500, 'SA_APPROVAL_REQUIRED'),
    designRow('PY-0005', 'Kumar village farming', 'FMR-00124', 'PO-2026-0038', 9_800, 'READY_FOR_PAYMENT'),
    designRow('PY-0001', 'Rajesh Farm', 'FMR-00124', 'PO-2026-0038', 6_200, 'READY_FOR_PAYMENT'),
    designRow('PY-0024', 'Rajan Farming', 'FMR-00124', 'PO-2026-0038', 10_800, 'READY_FOR_PAYMENT'),
    designRow('PY-0081', 'Selvi Farm house', 'FMR-00124', 'PO-2026-0038', 12_500, 'SA_APPROVAL_REQUIRED'),
    // Designs 40 / 42 (codes as design 42 draws them).
    designRow('PY-0003', 'Suseela Devi Farm house', 'FMR-00168', 'PO-2026-0041', 9_500, 'READY_FOR_PAYMENT'),
    designRow('PY-0004', 'Kumaran farming', 'FMR-00177', 'PO-2026-0043', 6_000, 'READY_FOR_PAYMENT'),
    designRow('PY-0006', 'Lakshmi Farm house', 'FMR-00201', 'PO-2026-0045', 12_500, 'READY_FOR_PAYMENT'),
    designRow('PY-0007', 'Ramesh Farm', 'FMR-00210', 'PO-2026-0046', 8_400, 'READY_FOR_PAYMENT'),
    designRow('PY-0008', 'Selvi Farm house', 'FMR-00224', 'PO-2026-0047', 12_000, 'SA_APPROVAL_REQUIRED'),
    // The rest of the 12-farmer draft batch (₹1,54,300, 3 SA approval).
    brRow('PY-0009', 'Green Valley Farm', 'FMR-00277', 'PO-2026-0051', 37_600),
    brRow('PY-0010', 'Nilgiris Organic Farm', 'FMR-00288', 'PO-2026-0055', 10_000),
    brRow('PY-0011', 'Manikandan P', 'FMR-00291', 'PO-2026-0056', 10_000),
    brRow('PY-0012', 'Vijaya Lakshmi', 'FMR-00295', 'PO-2026-0057', 10_000),
    brRow('PY-0013', 'Arun Organic Farm', 'FMR-00298', 'PO-2026-0058', 10_000),
  ];
  // Totals for design 39's tiles: SA rows sum to ₹3,16,000 and direct rows to ₹3,16,200.
  const sa = spread(8, 2_35_400, 2_000);
  const direct = spread(35, 2_13_000, 500);
  [...sa, ...direct].forEach((rupees, i) => {
    const n = 100 + i;
    rows.push(brRow(`PY-0${n}`, pick(FARM_NAMES, i), `FMR-00${300 + i}`, `PO-2026-0${100 + i}`, rupees));
  });
  // Design 39's "Not Eligible 4": bank account not verified.
  for (let i = 0; i < 4; i++) {
    rows.push(brRow(`PY-009${i}`, pick(PERSON_NAMES, i), `FMR-00${360 + i}`, `PO-2026-0${160 + i}`, 5_000 + i * 700, false));
  }
  return rows;
}

export const MOCK_ELIGIBLE: readonly EligiblePayout[] = buildEligible();

/** The draft batch's selection, in the order designs 40, 42 and 43 list it. */
export const MOCK_DRAFT_SELECTION: readonly string[] = [
  'PY-0002',
  'PY-0003',
  'PY-0004',
  'PY-0006',
  'PY-0007',
  'PY-0008',
  'PY-0005',
  'PY-0009',
  'PY-0010',
  'PY-0011',
  'PY-0012',
  'PY-0013',
];

// ---------------------------------------------------------------------------------------------
// Design 59 — Payout list (142 batches + 144 single-farmer payouts = 286 rows)
// ---------------------------------------------------------------------------------------------

const batch = (
  id: string,
  batchNumber: string,
  rupees: number,
  settlementAt: string,
  status: BatchStatus,
  totalFarmers = 12,
): BatchRow => ({
  id,
  kind: 'BATCH',
  batchNumber,
  farmerName: null,
  farmerCode: null,
  payoutId: null,
  totalFarmers,
  amount: rs(rupees),
  settlementAt,
  createdBy: 'Super admin',
  method: 'BANK_TRANSFER',
  status,
});

const single = (id: string, payoutId: string, farmerName: string, farmerCode: string, rupees: number, settlementAt: string): BatchRow => ({
  id,
  kind: 'SINGLE',
  batchNumber: null,
  farmerName,
  farmerCode,
  payoutId,
  totalFarmers: null,
  amount: rs(rupees),
  settlementAt,
  createdBy: null,
  method: 'BANK_TRANSFER_API',
  status: 'SETTLED',
});

function buildBatches(): BatchRow[] {
  const rows: BatchRow[] = [
    batch('bat-0001', 'BAT-2026-0028', 1_28_400, '2026-11-12T17:40:00+05:30', 'PROCESSING'),
    batch('bat-0002', 'BAT-2026-0028', 1_54_300, '2026-11-10T17:40:00+05:30', 'COMPLETED'),
    single('sgl-0001', 'PY-0003', 'Suseela Devi', 'FMR-00168', 9_800, '2026-10-09T11:05:00+05:30'),
    batch('bat-0004', 'BAT-2026-0028', 80_000, '2026-11-10T17:40:00+05:30', 'AWAITING_APPROVAL'),
    batch('bat-0005', 'BAT-2026-0028', 2_04_300, '2026-11-10T17:40:00+05:30', 'COMPLETED'),
    batch('bat-0006', 'BAT-2026-0028', 53_200, '2026-11-10T17:40:00+05:30', 'COMPLETED'),
    batch('bat-0007', 'BAT-2026-0029', 36_400, '2026-11-09T17:40:00+05:30', 'FAILED'),
    batch('bat-0008', 'BAT-2026-0030', 96_000, '2026-11-08T17:40:00+05:30', 'SETTLED'),
  ];
  // 135 more batches (120 completed, 5 processing, 7 awaiting, 3 failed) and 143 single payouts.
  const statuses = place<BatchStatus>(135, 'COMPLETED', [
    { value: 'PROCESSING', count: 5, start: 2, step: 28 },
    { value: 'AWAITING_APPROVAL', count: 7, start: 5, step: 18 },
    { value: 'FAILED', count: 3, start: 12, step: 49 },
  ]);
  let b = 0;
  let s = 0;
  for (let k = 0; k < 278; k++) {
    const at = hoursBefore('2026-11-07T17:40:00+05:30', k * 9);
    const takeBatch = b < 135 && (k % 2 === 1 || s >= 143);
    if (takeBatch) {
      const status = pick(statuses, b);
      const number = b < 27 ? `BAT-2026-${pad(27 - b, 4)}` : `BAT-2025-${pad(400 - b, 4)}`;
      const rupees = 40_000 + Math.round(((b * 7_919) % 2_00_000) / 100) * 100;
      rows.push(batch(`bat-${pad(100 + b, 4)}`, number, rupees, at, status === 'COMPLETED' && b % 7 === 3 ? 'SETTLED' : status, 6 + (b % 10)));
      b++;
    } else {
      const rupees = 3_000 + Math.round(((s * 1_373) % 15_000) / 100) * 100;
      const name = s % 2 === 0 ? pick(PERSON_NAMES, s) : pick(FARM_NAMES, s);
      rows.push(single(`sgl-${pad(100 + s, 4)}`, `PY-${pad(1000 + s, 4)}`, name, `FMR-00${400 + (s % 500)}`, rupees, at));
      s++;
    }
  }
  return rows;
}

export const MOCK_BATCHES: readonly BatchRow[] = buildBatches();

// ---------------------------------------------------------------------------------------------
// Design 58 — Payout Batch Details
// ---------------------------------------------------------------------------------------------

const FARMER_STATUS: Readonly<Record<BatchStatus, FarmerPayoutStatus>> = {
  COMPLETED: 'COMPLETED',
  SETTLED: 'COMPLETED',
  PROCESSING: 'PROCESSING',
  AWAITING_APPROVAL: 'PENDING',
  FAILED: 'FAILED',
};

/** The draft batch's 12 farmers as batch-detail rows (designs 42, 43 and 58). */
export function draftFarmers(status: FarmerPayoutStatus | null): BatchFarmer[] {
  const byId = new Map(MOCK_ELIGIBLE.map((r) => [r.id, r]));
  return MOCK_DRAFT_SELECTION.flatMap((id) => {
    const r = byId.get(id);
    return r === undefined
      ? []
      : [{ payoutId: r.id, farmerName: r.farmerName, farmerCode: r.farmerCode, purchaseOrder: r.purchaseOrder, amount: r.amount, route: r.route, status: status ?? 'PENDING' }];
  });
}

export function mockBatchDetail(id: string): BatchDetail | null {
  const row = MOCK_BATCHES.find((b) => b.id === id && b.kind === 'BATCH');
  if (row === undefined || row.batchNumber === null) return null;
  const status = FARMER_STATUS[row.status];
  if (id === 'bat-0002') {
    // Design 58: BAT-2026-0028, submitted 18 Nov 2026 03:52 PM, the draft batch's 12 farmers.
    return { id, batchNumber: 'BAT-2026-0028', submittedAt: MOCK_SUBMITTED_AT, status: row.status, farmers: draftFarmers(status) };
  }
  const n = row.totalFarmers ?? 1;
  const index = MOCK_BATCHES.indexOf(row);
  const amounts = allocate(row.amount, Array.from({ length: n }, (_, i) => (i % 4) + 1));
  const farmers: BatchFarmer[] = amounts.map((amount, i) => ({
    payoutId: `PY-${pad(2000 + index * 16 + i, 4)}`,
    farmerName: i % 3 === 0 ? pick(PERSON_NAMES, (index + i)) : pick(FARM_NAMES, (index + i)),
    farmerCode: `FMR-00${pad(100 + ((index * 7 + i * 13) % 400), 3)}`,
    purchaseOrder: `PO-2026-0${pad(200 + i, 3)}`,
    amount,
    route: requiresSaApproval(amount, MOCK_DUAL_APPROVAL_THRESHOLD) ? 'SA_APPROVAL_REQUIRED' : 'READY_FOR_PAYMENT',
    status,
  }));
  return { id, batchNumber: row.batchNumber, submittedAt: hoursBefore(row.settlementAt, 24), status: row.status, farmers };
}

// ---------------------------------------------------------------------------------------------
// Design 60 — Transactions (286 rows)
// ---------------------------------------------------------------------------------------------

const txn = (
  n: number,
  payoutId: string,
  farmerName: string,
  farmerCode: string,
  purchaseOrder: string,
  rupees: number,
  status: TxnStatus,
  settledAt: string | null,
  method: TxnRow['method'] = 'BANK_TRANSFER_API',
): TxnRow => ({
  id: `txn-${pad(n, 4)}`,
  payoutId,
  farmerName,
  farmerCode,
  purchaseOrder,
  txnNumber: `TXN${78_543_020 + n}`,
  settlementRef: `SET-2026-${pad(155 + n, 5)}`,
  method,
  amount: rs(rupees),
  status,
  settledAt,
});

function buildTxns(): TxnRow[] {
  const rows: TxnRow[] = [
    txn(1, 'PY-0002', 'Ramesh Kumar', 'FMR-00124', 'PO-2026-0038', 18_500, 'SETTLED', '2026-10-09T11:05:00+05:30'),
    txn(2, 'PY-0003', 'Suseela Devi', 'FMR-00168', 'PO-2026-0041', 9_800, 'SETTLED', '2026-10-09T11:05:00+05:30'),
    txn(3, 'PY-0040', 'Manikandan P', 'FMR-00177', 'PO-2026-0043', 6_200, 'PROCESSING', null),
    txn(4, 'PY-0041', 'Vijaya Lakshmi', 'FMR-00201', 'PO-2026-0045', 12_000, 'SETTLED', '2026-10-09T11:05:00+05:30'),
    txn(5, 'PY-0081', 'Selvi Farm House', 'FMR-00224', 'PO-2026-0047', 12_500, 'AWAITING_APPROVAL', null),
    txn(6, 'PY-0037', 'Kumar Farm', 'FMR-00258', 'PO-2026-0048', 15_000, 'FAILED', null),
    txn(7, 'PY-0042', 'Green Valley Farm', 'FMR-00277', 'PO-2026-0051', 8_400, 'SETTLED', '2026-10-08T16:20:00+05:30'),
    txn(8, 'PY-0039', 'Nilgiris Organic Farm', 'FMR-00288', 'PO-2026-0055', 7_600, 'SETTLED', '2026-10-08T15:10:00+05:30'),
  ];
  // Totals for design 60: Settled ₹32,10,600 (254), Processing ₹1,54,300 (8),
  // Awaiting ₹2,60,000 (18), Failed (6, excluded from Total Payout).
  const amounts: Record<TxnStatus, number[]> = {
    SETTLED: spread(249, 31_54_300, 500),
    PROCESSING: spread(7, 1_48_100, 500),
    AWAITING_APPROVAL: spread(17, 2_47_500, 500),
    FAILED: spread(5, 45_000, 500),
  };
  const statuses = place<TxnStatus>(278, 'SETTLED', [
    { value: 'PROCESSING', count: 7, start: 10, step: 37 },
    { value: 'AWAITING_APPROVAL', count: 17, start: 7, step: 16 },
    { value: 'FAILED', count: 5, start: 25, step: 50 },
  ]);
  const used: Record<TxnStatus, number> = { SETTLED: 0, PROCESSING: 0, AWAITING_APPROVAL: 0, FAILED: 0 };
  statuses.forEach((status, k) => {
    const rupees = pick(amounts[status], used[status]++);
    const name = k % 2 === 0 ? pick(PERSON_NAMES, k) : pick(FARM_NAMES, k);
    const settledAt = status === 'SETTLED' ? hoursBefore('2026-10-08T12:00:00+05:30', k * 6) : null;
    rows.push(
      txn(9 + k, `PY-${pad(3000 + k, 4)}`, name, `FMR-00${300 + (k % 600)}`, `PO-2026-0${pad(56 + k, 3)}`, rupees, status, settledAt, k % 5 === 4 ? 'BANK_TRANSFER' : 'BANK_TRANSFER_API'),
    );
  });
  return rows;
}

export const MOCK_TXNS: readonly TxnRow[] = buildTxns();
