/**
 * MOCK data for the inventory shell's Stock, Ledger and Verify tabs and the Stock Physical Count &
 * Adjustment screen, pinned to the approved designs 25 (Stock List), 26 (Stock Ledger),
 * 27 (Stock Verification) and 28 (Stock Physical Count & Adjustment).
 *
 * Served only through StockTabsService (stock-tabs.service.ts); nothing else imports this file
 * except the unit tests. Shapes follow docs/openapi.yaml: quantities are `Quantity` decimal-kg
 * strings, instants are ISO 8601 with the Asia/Kolkata offset.
 */
import type {
  LedgerMovement,
  StockItem,
  StockWarehouse,
  VerificationRecord,
  VerifyProduct,
} from './stock-tabs.logic';

export const MOCK_STOCK_WAREHOUSES: readonly StockWarehouse[] = [
  { id: 'wh-ooty', name: 'Main Warehouse – Ooty', isMain: true },
  { id: 'wh-coonoor', name: 'Coonoor Warehouse', isMain: false },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse', isMain: false },
  { id: 'wh-gudalur', name: 'Gudalur Warehouse', isMain: false },
];

/** The warehouse the Ledger and Verify tabs open on (designs 26 and 27). */
export const MOCK_DEFAULT_WAREHOUSE_ID = 'wh-coonoor';

export const MOCK_GRADES: readonly string[] = ['GRADE_1', 'GRADE_2', 'GRADE_3'];

/** Mirrors `system_config.low_stock_threshold_kg` (seeded at 50 kg; BR-165 reports it). */
export const MOCK_STOCK_THRESHOLDS: { readonly lowStockThresholdKg: string | null } = {
  lowStockThresholdKg: '50.000',
};

/** Design 25. `cropId` is what `/inventory/crops/:cropId` takes. */
export const MOCK_STOCK_ITEMS: readonly StockItem[] = [
  {
    id: 'stk-001',
    cropId: 'crop-tomato',
    cropName: 'Tomato',
    grade: 'GRADE_1',
    warehouseId: 'wh-ooty',
    warehouseName: 'Main Warehouse – Ooty',
    availableKg: '245.000',
    reservedKg: '50.000',
    allocatedKg: '120.000',
    batchCodes: ['BAT-2026-00124'],
    lastUpdatedAt: '2026-09-24T10:32:00+05:30',
  },
  {
    id: 'stk-002',
    cropId: 'crop-carrot',
    cropName: 'Carrot',
    grade: 'GRADE_1',
    warehouseId: 'wh-coonoor',
    warehouseName: 'Coonoor Warehouse',
    availableKg: '12.000',
    reservedKg: '0.000',
    allocatedKg: '0.000',
    batchCodes: ['BAT-2026-00118'],
    lastUpdatedAt: '2026-09-24T10:20:00+05:30',
  },
  {
    id: 'stk-003',
    cropId: 'crop-beetroot',
    cropName: 'Beetroot',
    grade: 'GRADE_1',
    warehouseId: 'wh-kotagiri',
    warehouseName: 'Kotagiri Warehouse',
    availableKg: '60.000',
    reservedKg: '5.000',
    allocatedKg: '15.000',
    batchCodes: ['BAT-2026-00121'],
    lastUpdatedAt: '2026-09-24T09:58:00+05:30',
  },
  {
    id: 'stk-004',
    cropId: 'crop-spinach',
    cropName: 'Spinach',
    grade: 'GRADE_2',
    warehouseId: 'wh-gudalur',
    warehouseName: 'Gudalur Warehouse',
    availableKg: '0.000',
    reservedKg: '0.000',
    allocatedKg: '0.000',
    batchCodes: ['BAT-2026-00109'],
    lastUpdatedAt: '2026-09-24T09:45:00+05:30',
  },
];

/** Design 26, all at Coonoor. */
export const MOCK_LEDGER_MOVEMENTS: readonly LedgerMovement[] = [
  {
    id: 'mv-001', warehouseId: 'wh-coonoor', cropId: 'crop-tomato', cropName: 'Tomato', grade: 'GRADE_1',
    movementType: 'RECEIPT', refs: [{ kind: 'BATCH', code: 'BAT-2026-00124' }, { kind: 'GR', code: 'GR-1024' }],
    occurredAt: '2026-09-24T10:54:00+05:30', qtyKg: '100.000', runningBalanceKg: '100.000',
  },
  {
    id: 'mv-002', warehouseId: 'wh-coonoor', cropId: 'crop-carrot', cropName: 'Carrot', grade: 'GRADE_1',
    movementType: 'DISPATCH', refs: [{ kind: 'ORDER', code: 'ORD-10242' }],
    occurredAt: '2026-09-24T14:30:00+05:30', qtyKg: '20.000', runningBalanceKg: '80.000',
  },
  {
    id: 'mv-003', warehouseId: 'wh-coonoor', cropId: 'crop-beetroot', cropName: 'Beetroot', grade: 'GRADE_1',
    movementType: 'ALLOCATION_ONLINE', refs: [{ kind: 'ALLOC', code: 'ALO-10087' }],
    occurredAt: '2026-09-24T14:32:00+05:30', qtyKg: '30.000', runningBalanceKg: '110.000',
  },
  {
    id: 'mv-004', warehouseId: 'wh-coonoor', cropId: 'crop-beans', cropName: 'Beans', grade: 'GRADE_2',
    movementType: 'RESERVATION_HOLD', refs: [{ kind: 'ORDER', code: 'ORD-10245' }],
    occurredAt: '2026-09-24T15:10:00+05:30', qtyKg: '10.000', runningBalanceKg: '100.000',
  },
  {
    id: 'mv-005', warehouseId: 'wh-coonoor', cropId: 'crop-potato', cropName: 'Potato', grade: 'GRADE_1',
    movementType: 'RECEIPT', refs: [{ kind: 'BATCH', code: 'BAT-2026-00131' }, { kind: 'GR', code: 'GR-1056' }],
    occurredAt: '2026-09-25T09:15:00+05:30', qtyKg: '200.000', runningBalanceKg: '300.000',
  },
  {
    id: 'mv-006', warehouseId: 'wh-coonoor', cropId: 'crop-cabbage', cropName: 'Cabbage', grade: 'GRADE_1',
    movementType: 'DISPATCH', refs: [{ kind: 'ORDER', code: 'ORD-10278' }],
    occurredAt: '2026-09-25T11:40:00+05:30', qtyKg: '50.000', runningBalanceKg: '250.000',
  },
  {
    id: 'mv-007', warehouseId: 'wh-coonoor', cropId: 'crop-spinach', cropName: 'Spinach', grade: 'GRADE_2',
    movementType: 'ALLOCATION_ONLINE', refs: [{ kind: 'ALLOC', code: 'ALO-10092' }],
    occurredAt: '2026-09-25T13:20:00+05:30', qtyKg: '25.000', runningBalanceKg: '225.000',
  },
  {
    id: 'mv-008', warehouseId: 'wh-coonoor', cropId: 'crop-onion', cropName: 'Onion', grade: 'GRADE_1',
    movementType: 'RECEIPT', refs: [{ kind: 'BATCH', code: 'BAT-2026-00137' }, { kind: 'GR', code: 'GR-1068' }],
    occurredAt: '2026-09-25T15:45:00+05:30', qtyKg: '150.000', runningBalanceKg: '375.000',
  },
];

/** "Load earlier movements" — the mock has none before the designed eight. */
export const MOCK_EARLIER_MOVEMENTS: readonly LedgerMovement[] = [];

/** The date range design 26 opens on (inclusive, Asia/Kolkata). */
export const MOCK_LEDGER_DEFAULT_RANGE = { from: '2026-09-01', to: '2026-09-30' } as const;

/** Design 27 product select, at Coonoor. */
export const MOCK_VERIFY_PRODUCTS: readonly VerifyProduct[] = [
  {
    id: 'vp-tomato-g1', warehouseId: 'wh-coonoor', cropId: 'crop-tomato', cropName: 'Tomato', grade: 'GRADE_1',
    batchCode: 'BAT-2026-00124', storageLocation: 'Cold Storage - A03', systemQtyKg: '100.000',
  },
  {
    id: 'vp-carrot-g1', warehouseId: 'wh-coonoor', cropId: 'crop-carrot', cropName: 'Carrot', grade: 'GRADE_1',
    batchCode: 'BAT-2026-00118', storageLocation: 'Cold Storage - A01', systemQtyKg: '80.000',
  },
  {
    id: 'vp-beans-g2', warehouseId: 'wh-coonoor', cropId: 'crop-beans', cropName: 'Beans', grade: 'GRADE_2',
    batchCode: 'BAT-2026-00109', storageLocation: 'Dry Storage - B02', systemQtyKg: '50.000',
  },
];

/** Design 27 Verification History. */
export const MOCK_VERIFICATIONS: readonly VerificationRecord[] = [
  {
    id: 'sv-003', warehouseId: 'wh-coonoor', productId: 'vp-tomato-g1', cropName: 'Tomato', grade: 'GRADE_1',
    countedAt: '2026-09-24T11:05:00+05:30', systemQtyKg: '100.000', countedQtyKg: '95.000',
    status: 'RECONCILED', adjustmentStatus: 'PENDING',
  },
  {
    id: 'sv-002', warehouseId: 'wh-coonoor', productId: 'vp-carrot-g1', cropName: 'Carrot', grade: 'GRADE_1',
    countedAt: '2026-09-20T10:15:00+05:30', systemQtyKg: '80.000', countedQtyKg: '80.000',
    status: 'RECONCILED', adjustmentStatus: null,
  },
  {
    id: 'sv-001', warehouseId: 'wh-coonoor', productId: 'vp-beans-g2', cropName: 'Beans', grade: 'GRADE_2',
    countedAt: '2026-09-15T16:40:00+05:30', systemQtyKg: '50.000', countedQtyKg: '48.000',
    status: 'RECONCILED', adjustmentStatus: 'APPROVED',
  },
];

export interface CountChecklistItem {
  id: 'LOCATION' | 'BATCH' | 'QUANTITY' | 'DAMAGE' | 'CONFIRMED';
  checked: boolean;
}

export type AdjustmentReason = 'COUNTING_ERROR' | 'DAMAGED' | 'SPOILED' | 'THEFT_LOSS' | 'DATA_ENTRY';

export type TimelineStep = 'CREATED' | 'SUBMITTED' | 'AWAITING';

/** Design 28: the count in progress and the adjustment request it raised (BR-107, BR-164). */
export interface CountSession {
  productId: string;
  countedQtyKg: string;
  checklist: readonly CountChecklistItem[];
  reason: AdjustmentReason;
  notes: string;
  evidence: readonly string[];
  /** BR-164 stable adjustment code. */
  requestCode: string;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  timeline: readonly { step: TimelineStep; at: string | null }[];
  approvedBy: string | null;
  approvedAt: string | null;
  comments: string | null;
}

export const MOCK_COUNT_SESSION: CountSession = {
  productId: 'vp-tomato-g1',
  countedQtyKg: '95.000',
  checklist: [
    { id: 'LOCATION', checked: true },
    { id: 'BATCH', checked: true },
    { id: 'QUANTITY', checked: true },
    { id: 'DAMAGE', checked: false },
    { id: 'CONFIRMED', checked: false },
  ],
  reason: 'COUNTING_ERROR',
  notes: 'Physical count found 95 KG against system quantity of 100 KG.',
  evidence: ['Evidence 1', 'Evidence 2'],
  requestCode: 'ADJ-000128',
  approvalStatus: 'PENDING',
  timeline: [
    { step: 'CREATED', at: '2026-09-15T15:30:00+05:30' },
    { step: 'SUBMITTED', at: '2026-09-15T15:31:00+05:30' },
    { step: 'AWAITING', at: null },
  ],
  approvedBy: null,
  approvedAt: null,
  comments: null,
};
