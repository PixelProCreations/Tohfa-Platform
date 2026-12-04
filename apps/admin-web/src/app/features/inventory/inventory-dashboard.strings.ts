/**
 * UI string catalogue for Inventory & Warehouse → dashboard. Per root CLAUDE.md §2.7 strings do
 * not live in components.
 */
const GRADE_LABELS: Readonly<Record<string, string>> = {
  GRADE_1: 'Grade 1',
  GRADE_2: 'Grade 2',
  GRADE_3: 'Grade 3',
  REJECT: 'Reject',
};

const DATE = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const INVENTORY_DASHBOARD_STRINGS = {
  TITLE: 'Inventory & Warehouse',
  SUBTITLE: 'Monitor stock levels, warehouse capacity and daily operations',
  INCOMING_SHIPMENTS: 'Incoming Shipments',
  ADD_WAREHOUSE: 'Add Warehouse',

  LOAD_ERROR: 'Some inventory figures could not be loaded. Showing what is available.',
  NO_ACCESS: 'Your role cannot view inventory batches, so stock figures are not shown.',

  KPI_REGION: 'Inventory summary',
  KPI_TOTAL_STOCK: 'Total Available Stock',
  KPI_BATCHES: 'Inventory Batches',
  KPI_LOW_STOCK: 'Low-Stock Items',
  KPI_PENDING_VERIFICATION: 'Pending Verification',
  KPI_PENDING_TRANSFERS: 'Pending Transfer Receipts',
  KPI_DISCREPANCIES: 'Stock Discrepancies',
  NOT_CONFIGURED: 'Not configured',
  NOT_AVAILABLE: '—',
  kg: (value: string): string => `${value} kg`,
  atLeast: (n: number): string => `${n}+`,
  batchesHint: 'Active batches',
  BATCHES_TRUNCATED: (n: number): string => `Showing items from the ${n} most recent active batches.`,

  COMPARISON: 'Warehouse Comparison',
  WAREHOUSE_OVERVIEW: 'Warehouse Overview',
  VIEW_ALL: 'View All',
  COL_WAREHOUSE: 'Warehouse',
  COL_STOCK_KG: 'Stock (kg)',
  COL_CAPACITY_KG: 'Capacity (kg)',
  COL_UTILIZATION: 'Utilization',
  COL_ACTIONS: 'Actions',
  NOT_SET: 'Not set',
  percent: (value: string): string => `${value}%`,
  openWarehouses: (name: string): string => `Open warehouse list for ${name}`,
  NO_WAREHOUSES: 'No warehouses in your scope.',
  NEAR_FULL: 'At or above the near-full alert threshold',

  STOCK_ALERTS: 'Stock Alerts',
  NO_ALERTS: 'No stock alerts right now.',
  ALERTS_NOT_CONFIGURED: 'Stock thresholds are not configured, so no alerts are raised.',
  STATUS: {
    LOW_STOCK: 'Low Stock',
    REORDER_SOON: 'Reorder Soon',
    IN_STOCK: 'In Stock',
    NOT_CONFIGURED: 'Not configured',
  } as const,

  itemsTitle: (n: number): string => `Stock Items (${n})`,
  ALL_CATEGORIES: 'All Categories',
  CATEGORY_GAP: 'Crop categories come from the crop taxonomy, which your role cannot read, so this filter is not available.',
  ALL_WAREHOUSES: 'All Warehouses',
  FILTER_CATEGORY: 'Filter by category',
  FILTER_WAREHOUSE: 'Filter by warehouse',
  SEARCH_LABEL: 'Search items',
  SEARCH_PLACEHOLDER: 'Search item...',
  COL_SNO: 'S.No',
  COL_ITEM: 'Item Name',
  COL_CATEGORY: 'Category',
  COL_GRADE: 'Grade',
  COL_STATUS: 'Status',
  COL_LAST_UPDATED: 'Last Updated',
  ITEMS_EMPTY: 'No inventory items match these filters.',
  ITEMS_LOADING: 'Loading inventory…',
  showing: (first: number, last: number, total: number): string =>
    total === 0 ? 'Showing 0 items' : `Showing ${first}–${last} of ${total} items`,
  PREV_PAGE: 'Previous',
  NEXT_PAGE: 'Next',
  viewBatch: (crop: string): string => `View latest batch of ${crop}`,
  openCrop: (crop: string): string => `Open stock details for ${crop}`,
  editItem: (crop: string): string => `Edit ${crop}`,
  deleteItem: (crop: string): string => `Remove ${crop}`,
  DELETE_HINT: 'Stock is never deleted: it leaves only through an approved stock adjustment (BR-37).',
  warehouseActions: (name: string): string => `Actions for ${name}`,
  CROP_IMAGE: 'Crop image',
  grade: (code: string): string => GRADE_LABELS[code] ?? code,
  /** `receivedOn` is a calendar date; formatted in UTC so it never shifts a day. */
  date: (iso: string): string => {
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(d.getTime()) ? iso : DATE.format(d);
  },

  QUICK_LINKS: 'Quick Links',
  NOT_AVAILABLE_YET: 'This screen is not available in the admin console yet.',
  QL_STOCK_LEDGER: 'Stock Ledger, Batches & Verify',
  QL_TRANSFERS: 'Inter-Warehouse Transfers',
  QL_STORAGE_LOCATIONS: 'Storage Locations',
  QL_CAPACITY: 'View Capacity',
  QL_ISSUES: 'Operations Issue',
  QL_RECEIVE: 'Receive Goods',
  QL_CASH_TOPUP: 'Cash Top-Up',
  QL_DAILY_SUMMARY: 'Daily Summary',
  QL_TOPUP_HISTORY: 'Top-Up History',
  QL_STOCK_OVERVIEW: 'Stock Overview',
} as const;
