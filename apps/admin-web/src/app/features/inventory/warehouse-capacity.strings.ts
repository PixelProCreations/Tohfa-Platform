/**
 * UI string catalogue for Inventory → Warehouse Capacity. Per root CLAUDE.md §2.7 strings do not
 * live in components.
 */
export const WAREHOUSE_CAPACITY_STRINGS = {
  BACK: 'Inventory & Warehouse',
  BACK_LABEL: 'Back to Inventory & Warehouse',
  TITLE: 'Warehouse Capacity',
  SUBTITLE: 'Monitor storage utilization across all warehouses and storage areas.',
  LOAD_ERROR: 'Capacity figures could not be loaded.',
  LOADING: 'Loading capacity…',
  EMPTY: 'No warehouses to show.',
  NOT_AVAILABLE: '—',

  KPI_REGION: 'Capacity summary',
  KPI_TOTAL: 'Total Capacity',
  KPI_OCCUPIED: 'Occupied',
  KPI_AVAILABLE: 'Available',
  KPI_STATUS: 'Status',

  STATUS: {
    OPERATIONAL: 'Operational',
    MAINTENANCE: 'Maintenance',
    CLOSED: 'Closed',
  } as const,
  /** KPI tile status when at least one warehouse is not operational. */
  STATUS_ATTENTION: 'Attention',

  COMPARISON_TITLE: 'Warehouse Comparison',
  COL_SNO: 'S.No',
  COL_WAREHOUSE: 'Warehouse',
  COL_UTILIZATION: 'Utilization',
  COL_OCCUPIED: 'Occupied Capacity',
  COL_AVAILABLE: 'Available Capacity',
  COL_TOTAL: 'Total Capacity',

  AREA_TITLE: 'Storage Area Capacity',
  LOCATION_TITLE: 'Location Capacity',
  VIEW: 'View',
  VIEW_AREAS_LABEL: 'View storage areas',
  VIEW_LOCATIONS_LABEL: 'View storage locations',

  BREAKDOWN_TITLE: 'Warehouse Capacity Breakdown',
  COL_COLD: 'Cold Storage (Capacity | Utilization)',
  COL_DRY: 'Dry Storage (Capacity | Utilization)',
  COL_TOTAL_UTILIZATION: 'Total Utilization',
  COL_STATUS: 'Status',
  COL_ACTIONS: 'Actions',
  VIEW_DETAILS: 'View Details',
  viewDetailsLabel: (warehouse: string): string => `View storage locations of ${warehouse}`,

  NEAR_FULL_HINT: 'At or above the near-full capacity threshold',

  /** `68%`. */
  percent: (p: number): string => `${p}%`,
  /** `2,720 kg`. */
  kg: (value: string): string => `${value} kg`,
  /** `6,800 / 10,000 kg`. */
  ofKg: (used: string, capacity: string): string => `${used} / ${capacity} kg`,
  /** `2,800 kg | 70%`. */
  section: (capacity: string, percent: string): string => `${capacity} kg | ${percent}`,
} as const;
