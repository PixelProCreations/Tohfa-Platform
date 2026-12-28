/**
 * UI string catalogue for the Warehouses list screen (route `/warehouses`). Per root CLAUDE.md
 * §2.7 strings do not live in components.
 */
export const WAREHOUSES_STRINGS = {
  TITLE: 'Warehouses',

  KPI_REGION: 'Warehouse summary',
  // Labels and subtitles are the mobile Warehouse Overview's, word for word.
  KPI: {
    totalAvailable: { label: 'Total Available Stock', hint: 'Available in warehouse' },
    batches: { label: 'Inventory Batches', hint: 'Across active nodes' },
    lowStock: { label: 'Low Stock Items', hint: 'Needs attention' },
    pendingVerification: { label: 'Pending Verification', hint: 'Counts awaiting reconciliation' },
    inTransit: { label: 'Pending Transfer Receipts', hint: 'In transit' },
    discrepancies: { label: 'Stock Discrepancies', hint: 'Needs reconciliation' },
  },
  kg: (value: string): string => `${value} kg`,
  percent: (value: string): string => `${value}%`,
  DASH: '—',
  FIGURE_LOADING: '…',
  /** A count cut off at one page of a list that has no total. */
  atLeast: (count: string): string => `${count}+`,

  SEARCH_LABEL: 'Search warehouses',
  SEARCH_PLACEHOLDER: 'Search warehouse name, ID, location...',
  STATUS_LABEL: 'Status',
  ALL_STATUSES: 'All Statuses',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  LOCATION_LABEL: 'Location',
  ALL_LOCATIONS: 'All Locations',
  REFRESH: 'Refresh',

  COL_NAME: 'Warehouse Name',
  COL_CODE: 'Warehouse ID',
  COL_CAPACITY: 'Capacity / Utilization',
  COL_PRODUCTS: 'Products',
  COL_BATCHES: 'Batches',
  COL_AVAILABLE: 'Available',
  COL_PENDING_RECEIPTS: 'Pending receipts',
  COL_TRANSFERS: 'Transfers',
  COL_DISCREPANCIES: 'Open discrepancies',
  COL_STATUS: 'Status',
  COL_ACTIONS: 'Actions',

  TYPE: { MAIN: 'Main Warehouse', SUB: 'Sub Warehouse' } as const,
  NEAR_FULL: 'At or above the near-full threshold',
  CAPACITY_FAILED: 'Failed to load',
  subtitle: (type: string, city: string | null): string => (city ? `${type} · ${city}` : type),

  VIEW: 'View',
  viewWarehouse: (name: string): string => `View ${name}`,

  LOADING: 'Loading warehouses...',
  EMPTY: 'No warehouses yet',
  NO_MATCH: 'No warehouse matches this search or filter.',
  LOAD_ERROR: 'Warehouses could not be loaded.',
  FIGURES_FAILED: 'Some figures could not be loaded.',
  FIGURES_NO_ACCESS: 'Figures your role cannot view show —.',
  RETRY: 'Retry',
  NO_ACCESS: 'Your role does not include viewing all warehouses.',
  footer: (first: number, last: number, total: number): string =>
    `Showing ${first} – ${last} of ${total} warehouses`,
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
} as const;
