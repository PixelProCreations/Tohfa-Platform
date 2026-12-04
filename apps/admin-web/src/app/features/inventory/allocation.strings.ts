/**
 * UI string catalogue for the inventory shell (Stock | Ledger | Allocation | Verify), Set Channel
 * Split, Adjust by Produce and Override Split. Per root CLAUDE.md §2.7 strings do not live in
 * components.
 */
import type { DisplayChannel, ProduceSort, SplitInvalidReason } from './allocation-split.logic';
import { INVENTORY_DASHBOARD_STRINGS as D } from './inventory-dashboard.strings';

const CHANNEL_LABELS: Readonly<Record<DisplayChannel, string>> = {
  ONLINE: 'Online',
  LIVE_MARKET: 'Live Market',
  HORECA: 'HoReCa',
  B2B: 'B2B',
  RESERVE: 'Reserve',
  BUFFER: 'Buffer',
};

const INVALID_REASONS: Readonly<Record<SplitInvalidReason, string>> = {
  SUM: 'The six channels must add up to exactly 100%.',
  RANGE: 'Each channel must be between 0% and 100%.',
  DEFERRED_CHANNEL: 'HoReCa and B2B cannot be allocated yet (BR-13); keep them at 0%.',
};

const SORT_LABELS: Readonly<Record<ProduceSort, string>> = {
  NAME: 'Produce Name',
  STOCK_DESC: 'Stock (high to low)',
  GRADE: 'Grade',
};

export const ALLOCATION_STRINGS = {
  // ---- Inventory shell ----
  TAB_STOCK: 'Stock',
  TAB_LEDGER: 'Ledger',
  TAB_ALLOCATION: 'Allocation',
  TAB_VERIFY: 'Verify',
  TABS_LABEL: 'Inventory views',
  STOCK_TITLE: 'Stock',
  STOCK_SUBTITLE: 'Active batches across your warehouses.',
  LEDGER_TITLE: 'Stock Ledger',
  LEDGER_SUBTITLE: 'Every stock movement, append-only.',
  ALLOCATION_TITLE: 'Stock Allocation',
  ALLOCATION_SUBTITLE: 'Allocate and monitor stock across different sales channels.',
  VERIFY_TITLE: 'Stock Verification',
  VERIFY_SUBTITLE: 'Physical counts against the ledger figure.',
  EDIT_SPLIT: 'Set channel split',

  // Stock tab
  COL_BATCH: 'Batch Code',
  COL_CROP: 'Crop',
  COL_GRADE: 'Grade',
  COL_WAREHOUSE: 'Warehouse',
  COL_STATUS: 'Status',
  COL_RECEIVED: 'Received',
  COL_AVAILABLE: 'Available',
  COL_RECEIVED_ON: 'Received On',
  COL_ACTION: 'Action',
  VIEW_DETAILS: 'View Details',
  NO_BATCHES: 'No inventory batches recorded.',
  LOW_STOCK: 'Low stock',

  // Verify tab
  COL_SYSTEM: 'System Qty',
  COL_COUNTED: 'Counted Qty',
  COL_VARIANCE: 'Variance',
  COL_VERIFIED_AT: 'Verified At',
  COL_ADJUSTMENT: 'Adjustment',
  NO_VERIFICATIONS: 'No stock verifications recorded.',
  LOAD_FAILED: 'Could not load this list. Try again later.',

  // ---- Stock Allocation tab ----
  TOTAL_SPLIT: 'Total Stock Split',
  VALUES_FROM_CONFIG: 'Values from config',
  VALUES_FROM_ALLOCATIONS: 'Values from current allocations',
  ALLOCATED: 'Allocated',
  CONSUMED: 'Consumed',
  RESERVED: 'Reserved',
  AVAILABLE: 'Available',
  WAREHOUSE_ALLOCATION: 'Warehouse Allocation',
  COL_WAREHOUSE_TOTAL: 'Warehouse Total',
  DEFERRED: 'Deferred',
  DEFERRED_HINT: 'HoReCa and B2B are sales channels, not allocation buckets yet (BR-13).',
  NO_WAREHOUSES: 'No warehouses in your scope.',
  NO_SPLIT: '—',

  // ---- Set Channel Split ----
  SPLIT_TITLE: 'Set Channel Split',
  SPLIT_SUBTITLE: 'Configure how the total stock is split across different sales channels.',
  BACK_TO_ALLOCATION: 'Back to Stock Allocation',
  TOTAL_STOCK: (kg: string): string => `Total Stock: ${kg} kg (100%)`,
  TOTAL_STOCK_UNKNOWN: 'Total Stock: —',
  CHANNEL_WISE: 'Channel-wise split (in %)',
  CHANNEL_WISE_HINT: 'The bar shows the split being edited.',
  WAREHOUSE: 'Warehouse',
  DEFAULT_WAREHOUSE: 'All warehouses (default)',
  // The form labels of both designs spell HORECA in capitals.
  PERCENT_LABEL: (channel: DisplayChannel): string =>
    `${channel === 'HORECA' ? 'HORECA' : CHANNEL_LABELS[channel]} (%)`,
  APPLY: 'Apply',
  TOTAL: 'Total',
  ADJUST_BY_PRODUCE_OPTIONAL: 'Adjust by Produce (optional)',
  ADJUST_BY_PRODUCE: 'Adjust by Produce',
  RESET: 'Reset',
  CONFIRM_UPDATE: 'Confirm & Update',
  SAVING: 'Saving…',
  PENDING: 'Pending',
  SAVED: 'Channel split updated.',
  SAVE_FAILED: 'The split was not saved. Check the values and try again.',
  NOTHING_PENDING: 'Apply a valid split to a warehouse first.',
  LOAD_CONFIG_FAILED: 'Could not load the configured split.',
  REQUIRED: 'required',

  // ---- Adjust by Produce ----
  PRODUCE_TITLE: 'Adjust by Produce',
  PRODUCE_SUBTITLE: 'Manage channel split for each produce and grade.',
  BACK_TO_SPLIT: 'Back to Set Channel Split',
  SEARCH_PLACEHOLDER: 'Search produce or grade…',
  SEARCH_LABEL: 'Search produce',
  FILTERS: 'Filters',
  ALL_GRADES: 'All grades',
  TYPES: (n: number): string => `${n} ${n === 1 ? 'Type' : 'Types'}`,
  SORT_BY: 'Sort by:',
  COL_NO: '#',
  COL_PRODUCE: 'Produce',
  COL_STOCK_MT: 'Stock (MT)',
  COL_CHANNEL_SPLIT: 'Channel Split (%)',
  DEFAULT_SPLIT: 'Default Split',
  OVERRIDDEN: 'Override',
  SET_DEFAULT_SPLIT: 'Set Default Split',
  SET_DEFAULT_GAP: 'No endpoint removes a produce override yet (specification gap).',
  OVERRIDE_SPLIT: 'Override Split',
  NO_PRODUCE: 'No produce in stock for this selection.',
  PRODUCE_NAME: (crop: string, grade: string): string => `${crop} – ${D.grade(grade)}`,
  PARTIAL_LIST: 'Showing the first pages of batches only.',

  // ---- Override Split ----
  OVERRIDE_TITLE: 'Override the Split',
  OVERRIDE_SUBTITLE: 'Adjust warehouse allocation percentages across sales channels.',
  PRODUCE: 'Produce',
  STOCK: 'Stock',
  DEFAULT_SPLIT_LABEL: 'Default split',
  BEFORE: 'Before',
  SELECT_WAREHOUSE: 'Select Warehouse',
  MUST_TOTAL_100: 'Percentages must total 100% to save the override.',
  SAVE_OVERRIDE: 'Save Override',
  OVERRIDE_SAVED: 'Override saved.',
  PRODUCE_LABEL: (crop: string, grade: string): string => `${crop} - ${D.grade(grade)}`,

  channel: (c: DisplayChannel): string => CHANNEL_LABELS[c],
  invalid: (r: SplitInvalidReason): string => INVALID_REASONS[r],
  sort: (s: ProduceSort): string => SORT_LABELS[s],
  grade: D.grade,
  percent: (p: number): string => `${p}%`,
  kg: (kg: string): string => `${kg} kg`,
} as const;
