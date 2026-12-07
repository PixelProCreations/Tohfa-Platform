/**
 * Stage E fixtures: TOHFA paying its farmers, and the warehouses' own spending.
 *
 * The real money model, nothing invented (owner decision): TOHFA buys produce from the farmer per
 * accepted goods receipt and pays the farmer per receipt (BR-144). A payout's amount is therefore
 * never written here: it is read from the payout-dues computation (`GET /admin/payout-dues`,
 * purchase-order price x accepted kg), so the seeded numbers tie to the screens to the paisa. No
 * commission, fee, TDS or revenue-share figure exists anywhere in this file.
 *
 * Whether a payout needs the Super Admin's second approval is decided by the payouts service from
 * `system_config.payout_dual_approval_threshold` (BR-31c), never by this file. The plan below only
 * names the final state each receipt's payout should reach; stage E follows whatever path the
 * service puts the payout on, and says so in the log when the configured threshold makes a planned
 * state unreachable (for example a planned PENDING_APPROVAL that the service released at once).
 *
 * Bank references are fake on their face (`DEMO-UTR-...`): no real transfer stands behind them.
 * Expense vendors are prefixed `DEMO` for the same reason.
 */
import type { ProduceGrade } from './stageB.data.js';

/** The state a planned payout is driven to. REQUESTED is absent: no service leaves a payout there. */
export type DemoPayoutTarget = 'PAID' | 'APPROVED' | 'PENDING_APPROVAL' | 'REJECTED';

export interface DemoReceiptRef {
  cropSlug: string;
  grade: ProduceGrade;
}

export interface DemoPayoutSpec {
  /** Stable key: drives the Idempotency-Keys of every step of this payout. */
  key: string;
  /** stageA.data.ts farmer key. */
  farmerKey: string;
  /** The accepted goods receipt(s) this payout settles in full, one payout_items row each. */
  receipts: readonly DemoReceiptRef[];
  mode: 'UPI' | 'IMPS' | 'NEFT';
  target: DemoPayoutTarget;
  /** PAID only: the bank's transfer reference (UTR) the admin records. Fake on its face. */
  bankReference?: string;
  /** REJECTED only: the Super Admin's reason (BR-234, at least 5 characters). */
  rejectionReason?: string;
}

/**
 * Every demo farmer gets at least one PAID payout. Receipts not named here stay as open dues, so the
 * payout-dues screen is not empty: Mahalingam's potato G1, Joseph's coffee and banana, Kamala's
 * pepper, and Nanjammal's tea (whose payout is REJECTED, which restores the due).
 */
export const STAGE_E_PAYOUTS: readonly DemoPayoutSpec[] = [
  // Mahalingam Bellie (Kotagiri)
  {
    key: 'kotagiri-carrot-g1',
    farmerKey: 'farmer-kotagiri',
    receipts: [{ cropSlug: 'carrot', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'PAID',
    bankReference: 'DEMO-UTR-N338260000101',
  },
  {
    key: 'kotagiri-carrot-g2',
    farmerKey: 'farmer-kotagiri',
    receipts: [{ cropSlug: 'carrot', grade: 'GRADE_2' }],
    mode: 'IMPS',
    target: 'PAID',
    bankReference: 'DEMO-UTR-I338260000102',
  },
  {
    key: 'kotagiri-cabbage-g1',
    farmerKey: 'farmer-kotagiri',
    receipts: [{ cropSlug: 'cabbage', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'PENDING_APPROVAL',
  },
  {
    key: 'kotagiri-beetroot-g2',
    farmerKey: 'farmer-kotagiri',
    receipts: [{ cropSlug: 'beetroot', grade: 'GRADE_2' }],
    mode: 'IMPS',
    target: 'APPROVED',
  },
  // Nanjammal Krishnan (Coonoor)
  {
    key: 'coonoor-cauliflower-g1',
    farmerKey: 'farmer-coonoor',
    receipts: [{ cropSlug: 'cauliflower', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'PAID',
    bankReference: 'DEMO-UTR-N338260000201',
  },
  {
    key: 'coonoor-beetroot-g1',
    farmerKey: 'farmer-coonoor',
    receipts: [{ cropSlug: 'beetroot', grade: 'GRADE_1' }],
    mode: 'IMPS',
    target: 'PAID',
    bankReference: 'DEMO-UTR-I338260000202',
  },
  {
    key: 'coonoor-tea-g1',
    farmerKey: 'farmer-coonoor',
    receipts: [{ cropSlug: 'tea', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'REJECTED',
    rejectionReason: 'Bank account name does not match the KYC record; re-verify the account before paying (demo).',
  },
  // Joseph Varghese (Gudalur)
  {
    key: 'gudalur-avocado-g1',
    farmerKey: 'farmer-gudalur',
    receipts: [{ cropSlug: 'avocado', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'PAID',
    bankReference: 'DEMO-UTR-N338260000301',
  },
  {
    key: 'gudalur-avocado-g2',
    farmerKey: 'farmer-gudalur',
    receipts: [{ cropSlug: 'avocado', grade: 'GRADE_2' }],
    mode: 'NEFT',
    target: 'APPROVED',
  },
  {
    key: 'gudalur-pepper-g1',
    farmerKey: 'farmer-gudalur',
    receipts: [{ cropSlug: 'pepper', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'PENDING_APPROVAL',
  },
  // Kamala Jogi (Kil Kotagiri)
  {
    // Two receipts settled by one payout (two payout_items rows).
    key: 'kil-kotagiri-potato-cabbage-g2',
    farmerKey: 'farmer-kil-kotagiri',
    receipts: [
      { cropSlug: 'potato', grade: 'GRADE_2' },
      { cropSlug: 'cabbage', grade: 'GRADE_2' },
    ],
    mode: 'NEFT',
    target: 'PAID',
    bankReference: 'DEMO-UTR-N338260000401',
  },
  {
    key: 'kil-kotagiri-beans-g1',
    farmerKey: 'farmer-kil-kotagiri',
    receipts: [{ cropSlug: 'beans', grade: 'GRADE_1' }],
    mode: 'NEFT',
    target: 'PAID',
    bankReference: 'DEMO-UTR-N338260000402',
  },
  {
    key: 'kil-kotagiri-beans-g2',
    farmerKey: 'farmer-kil-kotagiri',
    receipts: [{ cropSlug: 'beans', grade: 'GRADE_2' }],
    mode: 'IMPS',
    target: 'APPROVED',
  },
];

export type ExpenseCategoryName =
  | 'Loading'
  | 'Maintenance'
  | 'Other'
  | 'Transport'
  | 'Unloading'
  | 'Utilities'
  | 'Warehouse Operations';

export interface DemoExpenseSpec {
  /** Stable key: the expense's Idempotency-Key (stored on the row, BR-62). */
  key: string;
  warehouseCode: 'WH-OOTY' | 'WH-COON' | 'WH-KOTA' | 'WH-GUDA';
  /** expense_categories.name (seeded by 001_reference.sql, read-only). */
  category: ExpenseCategoryName;
  amount: string;
  /** Days before the seed's Asia/Kolkata date; 0 = today (counted by today's cash close when CASH). */
  daysAgo: number;
  paymentMethod: 'CASH' | 'UPI' | 'BANK';
  vendor: string;
  description: string;
}

/**
 * Warehouse spending over the last fortnight. Recorded by the warehouse's own admin: the Sub
 * Warehouse Admin for WH-KOTA, the Main Warehouse Admin (who must name the warehouse) elsewhere.
 * Every expense is RECORDED: BR-62 has no approval workflow (owner decision 2026-10-11).
 */
export const STAGE_E_EXPENSES: readonly DemoExpenseSpec[] = [
  {
    key: 'ooty-transport-coimbatore',
    warehouseCode: 'WH-OOTY',
    category: 'Transport',
    amount: '1850.00',
    daysAgo: 12,
    paymentMethod: 'BANK',
    vendor: 'DEMO Blue Hills Transport',
    description: 'Pickup truck hire, Ooty to Coimbatore delivery run',
  },
  {
    key: 'ooty-electricity',
    warehouseCode: 'WH-OOTY',
    category: 'Utilities',
    amount: '1420.00',
    daysAgo: 6,
    paymentMethod: 'BANK',
    vendor: 'DEMO Electricity Board',
    description: 'Cold room electricity, part of the month',
  },
  {
    key: 'ooty-crates',
    warehouseCode: 'WH-OOTY',
    category: 'Warehouse Operations',
    amount: '960.00',
    daysAgo: 3,
    paymentMethod: 'UPI',
    vendor: 'DEMO Nilgiri Packaging',
    description: 'Twelve plastic produce crates',
  },
  {
    key: 'ooty-unloading-today',
    warehouseCode: 'WH-OOTY',
    category: 'Unloading',
    amount: '450.00',
    daysAgo: 0,
    paymentMethod: 'CASH',
    vendor: 'DEMO Daily wage loaders',
    description: 'Unloading the morning receipts',
  },
  {
    key: 'kota-transport-collection',
    warehouseCode: 'WH-KOTA',
    category: 'Transport',
    amount: '1200.00',
    daysAgo: 10,
    paymentMethod: 'UPI',
    vendor: 'DEMO Kotagiri Goods Carrier',
    description: 'Farm collection run, Kotagiri and Kil Kotagiri',
  },
  {
    key: 'kota-cold-room-repair',
    warehouseCode: 'WH-KOTA',
    category: 'Maintenance',
    amount: '2150.00',
    daysAgo: 2,
    paymentMethod: 'BANK',
    vendor: 'DEMO Hilltop Refrigeration',
    description: 'Cold room compressor service',
  },
  {
    key: 'kota-unloading',
    warehouseCode: 'WH-KOTA',
    category: 'Unloading',
    amount: '380.00',
    daysAgo: 5,
    paymentMethod: 'CASH',
    vendor: 'DEMO Daily wage loaders',
    description: 'Unloading carrot and cabbage receipts',
  },
  {
    key: 'kota-loading-today',
    warehouseCode: 'WH-KOTA',
    category: 'Loading',
    amount: '240.00',
    daysAgo: 0,
    paymentMethod: 'CASH',
    vendor: 'DEMO Daily wage loaders',
    description: 'Loading the evening dispatch',
  },
  {
    key: 'coon-water',
    warehouseCode: 'WH-COON',
    category: 'Utilities',
    amount: '640.00',
    daysAgo: 8,
    paymentMethod: 'BANK',
    vendor: 'DEMO Municipal water supply',
    description: 'Water charges',
  },
  {
    key: 'coon-stationery',
    warehouseCode: 'WH-COON',
    category: 'Other',
    amount: '180.00',
    daysAgo: 4,
    paymentMethod: 'CASH',
    vendor: 'DEMO Stationery shop',
    description: 'Receipt books and labels',
  },
  {
    key: 'guda-transport',
    warehouseCode: 'WH-GUDA',
    category: 'Transport',
    amount: '1150.00',
    daysAgo: 7,
    paymentMethod: 'UPI',
    vendor: 'DEMO Gudalur Tempo Service',
    description: 'Avocado and pepper collection from Gudalur farms',
  },
  {
    key: 'guda-weighing-scale',
    warehouseCode: 'WH-GUDA',
    category: 'Maintenance',
    amount: '520.00',
    daysAgo: 1,
    paymentMethod: 'CASH',
    vendor: 'DEMO Scale repair works',
    description: 'Weighing scale calibration',
  },
];

export interface DemoCashCloseSpec {
  warehouseCode: 'WH-OOTY' | 'WH-KOTA';
  /** Counted cash = the system's expected closing minus this (0 = the till matched). */
  shortBy: string;
  note?: string;
}

/**
 * Today's daily cash close at the two counters that took cash top-ups in stage C (BR-74). The
 * expected figure is computed by the service; the seed only decides what was "counted".
 */
export const STAGE_E_CASH_CLOSES: readonly DemoCashCloseSpec[] = [
  { warehouseCode: 'WH-OOTY', shortBy: '0.00' },
  { warehouseCode: 'WH-KOTA', shortBy: '20.00', note: 'DEMO: Rs 20 short, change given at the counter' },
];
