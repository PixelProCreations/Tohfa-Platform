/**
 * UI string catalogue for Inventory → Storage Locations. Per root CLAUDE.md §2.7 strings do not
 * live in components.
 */
const COUNT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export const STORAGE_LOCATIONS_STRINGS = {
  BACK: 'Inventory & Warehouse',
  BACK_LABEL: 'Back to Inventory & Warehouse',
  TITLE: 'Storage Locations',
  SUBTITLE: 'View and manage storage areas across all warehouses.',
  LOAD_ERROR: 'Storage locations could not be loaded.',
  RETRY: 'Retry',
  NO_PERMISSION: 'You do not have permission to view warehouses, so storage locations cannot be listed.',
  LOADING: 'Loading storage locations…',
  EMPTY: 'No storage locations match these filters.',
  NOT_AVAILABLE: '—',

  KPI_REGION: 'Storage location summary',
  KPI_WAREHOUSES: 'Warehouses',
  KPI_LOCATIONS: 'Storage Locations',
  KPI_OCCUPIED: 'Occupied Locations',
  KPI_EMPTY: 'Empty Locations',
  count: (n: number): string => COUNT.format(n),

  FILTERS_REGION: 'Filter storage locations',
  SEARCH_LABEL: 'Search storage locations',
  SEARCH_PLACEHOLDER: 'Search location name, ID, code, type...',
  FILTER_WAREHOUSE: 'Warehouse',
  ALL_WAREHOUSES: 'All Warehouses',
  FILTER_TYPE: 'Storage Type',
  ALL_TYPES: 'All Storage Types',
  FILTER_STATUS: 'Status',
  ALL_STATUS: 'All Status',
  CLEAR: 'Clear Filters',

  STATUS: {
    OCCUPIED: 'Occupied',
    EMPTY: 'Empty',
    INACTIVE: 'Inactive',
  } as const,

  locations: (n: number): string => `${COUNT.format(n)} ${n === 1 ? 'Location' : 'Locations'}`,
  collapse: (warehouse: string): string => `Collapse ${warehouse}`,
  expand: (warehouse: string): string => `Expand ${warehouse}`,

  COL_SNO: 'S.No',
  COL_LOCATION: 'Storage Location',
  COL_TYPE: 'Storage Type',
  COL_ITEMS: 'Stock Items',
  COL_STATUS: 'Status',
  COL_UTILIZATION: 'Capacity Utilization',
  stockItems: (n: number): string => `${COUNT.format(n)} Stock Items`,
  /** `75% (750 KG / 1,000 KG)` — the design writes the unit in capitals. */
  utilization: (percent: string, used: string, capacity: string): string => `${percent} (${used} KG / ${capacity} KG)`,
  /** A location with no capacity set: `— (750 KG)`. */
  usedOnly: (percent: string, used: string): string => `${percent} (${used} KG)`,
  percent: (p: number): string => `${p}%`,
  NEAR_FULL_HINT: 'At or above the near-full capacity threshold',
} as const;
