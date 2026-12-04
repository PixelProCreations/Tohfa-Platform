/**
 * UI string catalogue for the Warehouses list screen (route `/warehouses`). Per root CLAUDE.md
 * §2.7 strings do not live in components.
 */
export const WAREHOUSES_STRINGS = {
  TITLE: 'Warehouses',
  SUBTITLE: 'Manage warehouse locations, inventory, capacity and staff.',
  ADD_WAREHOUSE: 'Add Warehouse',

  KPI_REGION: 'Warehouse summary',
  KPI_TOTAL: 'Total Warehouses',
  KPI_INVENTORY: 'Total Inventory',
  KPI_UTILIZATION: 'Avg. Capacity Utilization',
  KPI_STAFF: 'Total Staff',
  kg: (value: string): string => `${value} kg`,
  percent: (value: string): string => `${value}%`,
  DASH: '—',

  SEARCH_LABEL: 'Search warehouses',
  SEARCH_PLACEHOLDER: 'Search warehouse name, ID, location...',
  STATUS_LABEL: 'Status',
  ALL_STATUSES: 'All Statuses',
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  LOCATION_LABEL: 'Location',
  ALL_LOCATIONS: 'All Locations',
  REFRESH: 'Refresh',

  COL_NO: '#',
  COL_NAME: 'Warehouse Name',
  COL_CODE: 'Warehouse ID',
  COL_LOCATION: 'Location',
  COL_INVENTORY: 'Inventory (kg)',
  COL_UTILIZATION: 'Capacity Utilization',
  COL_STAFF: 'Staff',
  COL_STATUS: 'Status',
  COL_ACTIONS: 'Actions',

  TYPE: { MAIN: 'Main Warehouse', SUB: 'Sub Warehouse' } as const,
  NOT_SET: 'Not set',
  NEAR_FULL: 'At or above the near-full threshold',
  staffLabel: (n: number): string => `${n} staff`,

  VIEW: 'View',
  EDIT: 'Edit',
  MORE: 'More actions',
  viewWarehouse: (name: string): string => `View ${name}`,
  editWarehouse: (name: string): string => `Edit ${name}`,
  moreActions: (name: string): string => `More actions for ${name}`,
  MORE_UNAVAILABLE: 'More actions are not available yet.',

  LOADING: 'Loading warehouses...',
  EMPTY: 'No warehouses match these filters.',
  LOAD_ERROR: 'Warehouses could not be loaded. Try Refresh.',
  CAPACITY_PARTIAL: 'Inventory and utilization could not be loaded for some warehouses.',
  footer: (first: number, last: number, total: number): string =>
    `Showing ${first} – ${last} of ${total} warehouses`,
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
} as const;
