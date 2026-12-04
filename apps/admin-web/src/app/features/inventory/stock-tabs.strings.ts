/**
 * UI string catalogue for the inventory shell's Stock, Ledger and Verify tabs and the Stock
 * Physical Count & Adjustment screen (designs 25-28). Per root CLAUDE.md §2.7 strings do not live
 * in components. Tab labels and the Allocation tab's strings stay in allocation.strings.ts.
 */
import { INVENTORY_DASHBOARD_STRINGS as D } from './inventory-dashboard.strings';
import type { StockHealth, LedgerRefKind, MovementType, VerificationDisplay } from './stock-tabs.logic';
import type { AdjustmentReason, CountChecklistItem, TimelineStep } from './stock-tabs.mock';

const HEALTH: Readonly<Record<StockHealth, string>> = {
  HEALTHY: 'Healthy Stock',
  LOW: 'Low Stock',
  OUT: 'Out of Stock',
};

const MOVEMENT_FILTER: Readonly<Record<MovementType, string>> = {
  RECEIPT: 'Receipt',
  DISPATCH: 'Dispatch',
  ALLOCATION_ONLINE: 'Allocation (Online)',
  RESERVATION_HOLD: 'Reservation Hold',
};

const REF_PREFIX: Readonly<Record<LedgerRefKind, string>> = {
  BATCH: 'Batch',
  GR: 'Ref',
  ORDER: 'Order',
  ALLOC: 'Alloc',
};

const VERIFICATION: Readonly<Record<VerificationDisplay, string>> = {
  PENDING_REVIEW: 'Pending Review',
  MATCHED: 'Matched',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  DISPUTED: 'Disputed',
};

const CHECKLIST: Readonly<Record<CountChecklistItem['id'], string>> = {
  LOCATION: 'Storage location checked',
  BATCH: 'Batch checked',
  QUANTITY: 'Quantity counted',
  DAMAGE: 'Damaged quantity identified',
  CONFIRMED: 'Count confirmed',
};

const REASONS: Readonly<Record<AdjustmentReason, string>> = {
  COUNTING_ERROR: 'Physical Counting Error',
  DAMAGED: 'Damaged Stock',
  SPOILED: 'Spoilage / Expiry',
  THEFT_LOSS: 'Theft / Loss',
  DATA_ENTRY: 'Data Entry Error',
};

const TIMELINE: Readonly<Record<TimelineStep, string>> = {
  CREATED: 'Adjustment Created',
  SUBMITTED: 'Submitted for Approval',
  AWAITING: 'Awaiting Approval',
};

const APPROVAL: Readonly<Record<'PENDING' | 'APPROVED' | 'REJECTED', string>> = {
  PENDING: 'Pending Approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

export const STOCK_TABS_STRINGS = {
  // ---- Shell headers ----
  STOCK_TITLE: 'Stock List',
  STOCK_SUBTITLE: 'Monitor available, reserved and allocated stock across warehouses.',
  LEDGER_TITLE: 'Stock Ledger',
  LEDGER_SUBTITLE: 'Track all stock movements (receipts, dispatches, allocations and reservations) for a crop with running balance.',
  VERIFY_TITLE: 'Stock Verification',
  VERIFY_SUBTITLE: 'Verify system stock with physical stock count and track discrepancies.',
  EXPORT: 'Export',
  ADD_STOCK: 'Add Stock',
  WAREHOUSE_SELECT: 'Warehouse',

  // ---- KPIs ----
  KPI_REGION: 'Stock summary',
  KPI_TOTAL: 'Total Products',
  KPI_HEALTHY: 'Healthy Stock',
  KPI_LOW: 'Low Stock',
  KPI_OUT: 'Out of Stock',

  // ---- Stock filters + table ----
  FILTERS_REGION: 'Stock filters',
  SEARCH_STOCK: 'Search product, crop or batch',
  SEARCH_STOCK_LABEL: 'Search stock',
  ALL_WAREHOUSES: 'All Warehouses',
  ALL_GRADES: 'All Grades',
  STATUS_FILTER_LABEL: 'Stock status',
  STATUS_ALL: 'Stock Status: All',
  statusOption: (s: StockHealth): string => `Stock Status: ${HEALTH[s]}`,
  FILTER: 'Filter',
  RESET: 'Reset',
  COL_SNO: 'S.No',
  COL_PRODUCT_CROP: 'Product / Crop',
  COL_GRADE: 'Grade',
  COL_WAREHOUSE: 'Warehouse',
  COL_AVAILABLE: 'Available',
  COL_RESERVED: 'Reserved',
  COL_ALLOCATED: 'Allocated',
  COL_STOCK_STATUS: 'Stock Status',
  COL_LAST_UPDATED: 'Last Updated',
  COL_ACTIONS: 'Actions',
  NO_STOCK: 'No stock matches these filters.',
  PRODUCT_IMAGE: 'Product image',
  VIEW: 'View',
  ADJUST: 'Adjust stock (physical count)',
  MORE: 'More actions',
  VIEW_LEDGER: 'View ledger',
  VERIFY_STOCK: 'Verify stock',
  showingProducts: (first: number, last: number, total: number): string => `Showing ${first} – ${last} of ${total} products`,
  health: (h: StockHealth): string => HEALTH[h],
  CSV_FILENAME: 'stock-list.csv',

  // ---- Ledger ----
  LEDGER_CARD_TITLE: 'All Crop Stock Ledger',
  ledgerCardSubtitle: (warehouse: string): string =>
    `Track receipts, dispatches, allocations and reservations across all crops for ${warehouse}.`,
  SEARCH_LEDGER: 'Search crop, product or batch...',
  SEARCH_LEDGER_LABEL: 'Search movements',
  MOVEMENT_TYPE_LABEL: 'Movement Type',
  MOVEMENT_TYPE_PREFIX: 'Movement Type:',
  ALL: 'All',
  movementOption: (t: MovementType): string => MOVEMENT_FILTER[t],
  DATE_RANGE_LABEL: 'Date range',
  DATE_FROM: 'From',
  DATE_TO: 'To',
  ALL_DATES: 'All dates',
  dateRange: (from: string, to: string): string => `${from} – ${to}`,
  dateFromOnly: (from: string): string => `From ${from}`,
  dateToOnly: (to: string): string => `Until ${to}`,
  CLEAR_FILTER: 'Clear Filter',
  COL_CROP_PRODUCT: 'Crop / Product',
  COL_MOVEMENT_TYPE: 'Movement Type',
  COL_REFERENCE: 'Reference / Batch',
  COL_DATE_TIME: 'Date & Time',
  COL_QUANTITY: 'Quantity',
  COL_RUNNING_BALANCE: 'Running Balance',
  NO_MOVEMENTS: 'No movements match these filters.',
  ref: (kind: LedgerRefKind, code: string): string => `${REF_PREFIX[kind]}: ${code}`,
  showingMovements: (first: number, last: number, total: number): string => `Showing ${first} – ${last} of ${total} movements`,
  LOAD_EARLIER: 'Load earlier movements',
  NO_EARLIER: 'No earlier movements',

  // ---- Verify ----
  PRODUCT: 'Product',
  PRODUCT_LABEL: (crop: string, grade: string): string => `${crop} · ${D.grade(grade)}`,
  NO_PRODUCTS: 'No products to verify at this warehouse',
  SYSTEM_QUANTITY: 'System Quantity',
  SYSTEM_QUANTITY_CAPTION: 'SYSTEM QUANTITY',
  HISTORY_TITLE: 'Verification History',
  START_COUNT: 'Start Physical Count',
  COL_DATE: 'Date',
  COL_PRODUCT: 'Product',
  COL_SYSTEM_QTY: 'System Quantity',
  COL_PHYSICAL_QTY: 'Physical Quantity',
  COL_VARIANCE: 'Variance',
  COL_STATUS: 'Status',
  NO_VERIFICATIONS: 'No stock verifications recorded at this warehouse.',
  verification: (d: VerificationDisplay): string => VERIFICATION[d],
  VIEW_COUNT: 'View count',

  // ---- Physical count ----
  COUNT_TITLE: 'Stock Physical Count & Adjustment',
  COUNT_SUBTITLE: 'Verify physical stock, review variance and submit an adjustment for approval.',
  DETAILS_TITLE: 'Product & Stock Details',
  WAREHOUSE: 'Warehouse',
  GRADE: 'Grade',
  BATCH: 'Batch',
  STORAGE_LOCATION: 'Storage location',
  BROWSE_FILES: 'or browse files',
  PHYSICAL_COUNT_TITLE: 'Physical Count',
  PHYSICAL_COUNT_LABEL: 'Physical Count (Actual Quantity)',
  KG_UNIT: 'KG',
  varianceDetected: (system: string, physical: string): string =>
    `Variance detected: System ${system} KG vs Physical ${physical} KG.`,
  NO_VARIANCE: 'No variance: the physical count matches the system quantity.',
  INVALID_COUNT: 'Enter the counted quantity in kg, with up to 3 decimals.',
  CHECKLIST_TITLE: 'Verification Checklist',
  checklist: (id: CountChecklistItem['id']): string => CHECKLIST[id],
  VARIANCE_REVIEW: 'Variance Review',
  SYSTEM: 'SYSTEM',
  PHYSICAL: 'PHYSICAL',
  VARIANCE: 'VARIANCE',
  REASON: 'Reason',
  NOTES: 'Notes',
  evidenceCount: (n: number): string => `Evidence (${n})`,
  ADD_MORE: 'Add More',
  ADD_EVIDENCE_LABEL: 'Add evidence photos',
  ADJUSTMENT_REQUEST: 'Adjustment Request',
  REQUEST_ID: 'Request ID',
  ADJUSTMENT_TYPE: 'Adjustment Type',
  NO_ADJUSTMENT: 'No adjustment needed',
  EVIDENCE: 'Evidence',
  filesAttached: (n: number): string => `${n} ${n === 1 ? 'file' : 'files'} attached`,
  VIEW_FILES: 'View Files',
  HIDE_FILES: 'Hide Files',
  reason: (r: AdjustmentReason): string => REASONS[r],
  APPROVAL_STATUS: 'Approval Status',
  approval: (s: 'PENDING' | 'APPROVED' | 'REJECTED'): string => APPROVAL[s],
  timeline: (s: TimelineStep): string => TIMELINE[s],
  PENDING: 'Pending',
  APPROVAL_INFO: 'Approval Information',
  APPROVED_BY: 'Approved By',
  APPROVED_AT: 'Approved At',
  COMMENTS: 'Comments',
  NOT_ASSIGNED: 'Not assigned',
  BACK_TO_STOCK: 'Back to Stock List',
  VIEW_LEDGER_HISTORY: 'View Ledger History',

  // ---- Shared ----
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
  PER_PAGE_LABEL: 'Rows per page',
  perPage: (n: number): string => `${n} per page`,
  NONE: '—',
  grade: D.grade,
  /** `100 KG`, `-5 KG` (the designs print kg in capitals). */
  kg: (kg: string): string => `${kg} KG`,
  /** `+100 KG` / `−20 KG` / `30 KG`: `absKg` is unsigned, `sign` picks the glyph (typographic minus). */
  signedKg: (absKg: string, sign: 'plus' | 'minus' | 'none'): string =>
    `${sign === 'plus' ? '+' : sign === 'minus' ? '−' : ''}${absKg} KG`,
} as const;
