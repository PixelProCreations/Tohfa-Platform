/**
 * UI string catalogue for the inventory shell's Stock, Ledger and Verify tabs, the movement detail,
 * the variance review and the Physical Count screen (designs 25-28). Per root CLAUDE.md §2.7
 * strings do not live in components. Tab labels and the Allocation tab's strings stay in
 * allocation.strings.ts. The count, review and low-stock wording is the mobile app's.
 */
import { INVENTORY_DASHBOARD_STRINGS as D } from './inventory-dashboard.strings';
import type { LedgerRefKind, StockHealth } from './stock-tabs.logic';
import type { CountDraftError, VerificationDisplay } from './stock-verification.logic';

const HEALTH: Readonly<Record<StockHealth, string>> = {
  HEALTHY: 'Healthy Stock',
  LOW: 'Low Stock',
  OUT: 'Out of Stock',
};

const MOVEMENT: Readonly<Record<string, string>> = {
  RECEIPT: 'Receipt',
  SALE: 'Sale',
  TRANSFER_OUT: 'Transfer out',
  TRANSFER_IN: 'Transfer in',
  ADJUSTMENT: 'Adjustment',
  WASTAGE: 'Wastage',
  RETURN_IN: 'Return',
  RESERVATION: 'Reservation',
  RELEASE: 'Release',
};

const REF: Readonly<Record<LedgerRefKind, string>> = {
  GOODS_RECEIPT: 'Goods receipt',
  ORDER: 'Order',
  STOCK_TRANSFER: 'Transfer',
  STOCK_ADJUSTMENT: 'Stock adjustment',
  RETURN_REQUEST: 'Return',
};

const VERIFICATION: Readonly<Record<VerificationDisplay, string>> = {
  PENDING_REVIEW: 'Pending Review',
  MATCHED: 'Matched',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  DISPUTED: 'Disputed',
};

const APPROVAL: Readonly<Record<'PENDING' | 'APPROVED' | 'REJECTED', string>> = {
  PENDING: 'Pending Approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

const COUNT_ERROR: Readonly<Record<CountDraftError, string>> = {
  BATCH_REQUIRED: 'Choose the batch you counted.',
  COUNT_INVALID: 'Enter the counted quantity in kg, with at most 3 decimals.',
  NOTES_TOO_LONG: 'Notes can be at most 1000 characters.',
};

export const STOCK_TABS_STRINGS = {
  // ---- Shell headers ----
  STOCK_TITLE: 'Stock List',
  STOCK_SUBTITLE: 'Monitor available, reserved and allocated stock across warehouses.',
  LEDGER_TITLE: 'Stock Ledger',
  LEDGER_SUBTITLE: 'Track every stock movement with the batch balance after it.',
  VERIFY_TITLE: 'Stock Verification',
  VERIFY_SUBTITLE: 'Verify system stock with physical stock count and track discrepancies.',
  EXPORT: 'Export',
  ADD_STOCK: 'Add Stock',
  WAREHOUSE_SELECT: 'Warehouse',
  BACK_TO_INVENTORY: 'Back to Inventory',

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
  ALL_LOCATIONS: 'All Locations',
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
  COL_LAST_RECEIVED: 'Last Received',
  COL_ACTIONS: 'Actions',
  NO_STOCK: 'No stock matches these filters.',
  PRODUCT_IMAGE: 'Product image',
  VIEW: 'View product and batches',
  ADJUST: 'Physical count',
  MORE: 'More actions',
  VIEW_LEDGER: 'View ledger',
  VERIFY_STOCK: 'Verify stock',
  showingProducts: (first: number, last: number, total: number): string => `Showing ${first} – ${last} of ${total} products`,
  health: (h: StockHealth): string => HEALTH[h],
  CSV_FILENAME: 'stock-list.csv',
  PARTIAL_TOTALS: 'Not every batch could be read, so these totals may be partial.',
  NO_THRESHOLD: 'The low-stock threshold could not be read, so low stock is not marked.',

  // ---- Low stock ----
  LOW_STOCK_TITLE: 'Low Stock Alerts',
  LOW_STOCK_NOTE: 'Thresholds come from the system configuration.',
  LOW_STOCK_EMPTY: 'No products are below the low-stock threshold.',
  COL_THRESHOLD: 'Threshold',
  INITIATE_TRANSFER: 'Initiate Transfer',

  // ---- Ledger ----
  LEDGER_CARD_TITLE: 'All Crop Stock Ledger',
  ledgerCardSubtitle: (warehouse: string): string => `Every movement across all crops for ${warehouse}, newest first.`,
  SEARCH_LEDGER: 'Search loaded rows by crop, batch or reference',
  SEARCH_LEDGER_LABEL: 'Search movements',
  MOVEMENT_TYPE_LABEL: 'Movement Type',
  MOVEMENT_TYPE_PREFIX: 'Movement Type:',
  ALL: 'All',
  movement: (t: string): string => MOVEMENT[t] ?? 'Stock movement',
  DATE_RANGE_LABEL: 'Date range',
  DATE_FROM: 'From',
  DATE_TO: 'To',
  ALL_DATES: 'All dates',
  dateRange: (from: string, to: string): string => `${from} – ${to}`,
  dateFromOnly: (from: string): string => `From ${from}`,
  dateToOnly: (to: string): string => `Until ${to}`,
  CLEAR_FILTER: 'Clear Filter',
  ONE_BATCH: 'Showing the movements of one batch only.',
  ALL_BATCHES: 'Show all batches',
  COL_CROP_PRODUCT: 'Crop / Product',
  COL_BATCH: 'Batch',
  COL_MOVEMENT_TYPE: 'Movement Type',
  COL_REFERENCE: 'Reference',
  COL_DATE_TIME: 'Date & Time',
  COL_QUANTITY: 'Quantity',
  COL_BATCH_BALANCE: 'Batch Balance',
  NO_MOVEMENTS: 'No movements match these filters.',
  ref: (ref: { kind: LedgerRefKind | null; short: string }): string =>
    ref.kind === null ? ref.short : `${REF[ref.kind]} · ${ref.short}`,
  showingMovements: (first: number, last: number, total: number): string => `Showing ${first} – ${last} of ${total} loaded movements`,
  LOAD_EARLIER: 'Load earlier movements',
  NO_EARLIER: 'No earlier movements',
  OPEN_MOVEMENT: 'View movement detail',

  // ---- Movement detail ----
  MOVEMENT_TITLE: 'Stock Movement',
  QUANTITY_MOVEMENT: 'Quantity Movement',
  BEFORE: 'Before',
  MOVEMENT: 'Movement',
  AFTER: 'After',
  MOVEMENT_ID: 'Movement ID',
  RECORDED_BY: 'Recorded By',
  APPROVED_BY: 'Approved By',
  REMARKS: 'Remarks',
  VIEW_BATCH: 'View Batch',
  VIEW_ADJUSTMENT: 'View Adjustment',
  VIEW_BATCH_LEDGER: 'View Batch Ledger',
  CLOSE: 'Close',

  // ---- Verify ----
  VERIFY_NOTE: 'A physical count never changes stock. A difference becomes a stock adjustment that another admin approves.',
  BATCH_TO_COUNT: 'Batch to count',
  batchOption: (crop: string, grade: string, code: string): string => `${crop} · ${D.grade(grade)} · ${code}`,
  CHOOSE_BATCH: 'Choose a batch',
  NO_BATCHES: 'No active batches to verify at this warehouse',
  SYSTEM_QUANTITY: 'System Quantity',
  SYSTEM_QUANTITY_CAPTION: 'SYSTEM QUANTITY',
  HISTORY_TITLE: 'Verification History',
  ONLY_VARIANCE: 'Only counts with a variance',
  START_COUNT: 'Start Physical Count',
  COL_DATE: 'Date',
  COL_PRODUCT: 'Product',
  COL_SYSTEM_QTY: 'System Quantity',
  COL_PHYSICAL_QTY: 'Physical Quantity',
  COL_VARIANCE: 'Variance',
  COL_STATUS: 'Status',
  NO_VERIFICATIONS: 'No stock counts recorded yet.',
  NO_VARIANCES: 'No counts with a variance.',
  verification: (d: VerificationDisplay): string => VERIFICATION[d],
  VIEW_COUNT: 'Review count',
  showingCounts: (loaded: number, total: number): string => `Showing ${loaded} of ${total} counts`,

  // ---- Variance review ----
  REVIEW_TITLE: 'Variance Review',
  BACK_TO_COUNTS: 'Back to stock counts',
  COUNTED_AT: 'Counted',
  REFERENCE: 'Reference',
  COUNT_RESULT: 'Count result',
  SYSTEM: 'SYSTEM',
  PHYSICAL: 'PHYSICAL',
  VARIANCE: 'VARIANCE',
  REVIEW_MATCHED: 'The count matches the stock ledger. Nothing to adjust.',
  reviewRaised: (s: 'PENDING' | 'APPROVED' | 'REJECTED' | null): string =>
    s === null
      ? 'An adjustment for this variance has been raised.'
      : `An adjustment for this variance has been raised. Adjustment status: ${APPROVAL[s]}.`,
  REVIEW_LEDGER_NOTE:
    'The count never overwrites the system quantity. Raising an adjustment sends the variance for approval; stock moves only when another admin approves it.',
  RAISE: 'Raise Adjustment',
  RAISING: 'Raising…',
  RAISE_CONFIRM_TITLE: 'Raise an adjustment?',
  raiseConfirmBody: (variance: string): string => `A count correction of ${variance} will be sent for approval.`,
  KEEP: 'Keep as is',
  COUNT_NOT_FOUND: 'This count could not be found.',

  // ---- Physical count ----
  COUNT_TITLE: 'Physical Count',
  DETAILS_TITLE: 'Product & Stock Details',
  WAREHOUSE: 'Warehouse',
  PRODUCT: 'Product',
  GRADE: 'Grade',
  BATCH: 'Batch',
  STORAGE_LOCATION: 'Storage location',
  CHANGE_BATCH: 'Choose another batch',
  MORE_BATCHES: 'Load more batches',
  PHYSICAL_COUNT_TITLE: 'Physical Count',
  PHYSICAL_COUNT_LABEL: 'Counted quantity (kg)',
  KG_UNIT: 'KG',
  COUNT_NOTE: 'The system quantity is taken from the stock ledger when you record the count, so the variance is worked out on the server.',
  NOTES: 'Notes',
  NOTES_LABEL: 'Notes (optional)',
  NOTES_PLACEHOLDER: 'Anything the reviewer should know about this count',
  RECORD_COUNT: 'Record Count',
  RECORDING: 'Recording…',
  CANCEL: 'Cancel',
  countError: (e: CountDraftError): string => COUNT_ERROR[e],

  // ---- States and errors ----
  LOADING: 'Loading…',
  RETRY: 'Try again',
  LOAD_MORE: 'Load more',
  NO_PERMISSION: 'You do not have permission to view this.',
  ERROR_FORBIDDEN: 'You do not have permission to do this.',
  ERROR_STOCK_UNAVAILABLE: 'Stock has left this batch since the count, so the adjustment cannot be raised. Count the batch again.',
  ERROR_STATE: 'This count has changed since you opened it. Reload it and try again.',
  ERROR_COUNT_UNKNOWN:
    'No answer came back, so the count may or may not have been recorded. Press Record Count again without changing it: it is recorded only once.',
  ERROR_RAISE_UNKNOWN:
    'No answer came back, so the adjustment may or may not have been raised. Try again: it is raised only once.',

  // ---- Shared ----
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
  PER_PAGE_LABEL: 'Rows per page',
  perPage: (n: number): string => `${n} per page`,
  NONE: '—',
  crop: (name: string | null): string => name ?? 'Unnamed crop',
  grade: (g: string | null): string => (g === null ? '—' : D.grade(g)),
  /** `100 KG`, `-5 KG` (the designs print kg in capitals). */
  kg: (kg: string): string => `${kg} KG`,
  /** `+100 KG` / `−20 KG` / `30 KG`: `absKg` is unsigned, `sign` picks the glyph (typographic minus). */
  signedKg: (absKg: string, sign: 'plus' | 'minus' | 'none'): string =>
    `${sign === 'plus' ? '+' : sign === 'minus' ? '−' : ''}${absKg} KG`,
} as const;
