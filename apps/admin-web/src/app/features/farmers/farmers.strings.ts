/**
 * UI string catalogue for the Farmer Directory screen (SA-M3-S01).
 *
 * Wording comes from the Super Admin mobile Farmers screen (roles/admin/i18n/farmersList.en.json
 * and async.*; the full-admin cards and Quick Access from AdminAllFarmersScreen.tsx itself).
 *
 * Per root CLAUDE.md §2.7 user-facing strings do not live in components. The admin
 * console has no i18n framework yet, so — like the
 * other modules — this catalogue is the single source of truth until one exists.
 */
export const FARMERS_STRINGS = {
  NO_VALUE: '—',

  /** Admins who see every farmer (Super Admin, TOHFA Admin). */
  TITLE_FULL: 'Farmers Management',
  /** Scoped admins (Farmer Admin, warehouse admins). */
  TITLE_SCOPED: 'Farmer Management',
  SUBTITLE: 'Farmer Community',
  BACK_TO_DASHBOARD: 'Back to Dashboard',

  KPI_FULL_TOTAL: 'Total Farmers',
  KPI_FULL_PENDING: 'Pending Applications',
  KPI_FULL_ACTIVE: 'Active Farmers',
  KPI_FULL_DEACTIVATED: 'Deactivated',
  KPI_FULL_INACTIVE: 'Inactive',
  KPI_FULL_EXPIRED: 'Expired Certifications',
  KPI_FULL_SUBSCRIPTIONS: 'Subscription Overview',
  KPI_FULL_APPROVALS: 'Approval Inbox',

  KPI_ALL: 'All farmers',
  KPI_ACTIVE: 'Active',
  KPI_PENDING: 'Pending application',
  KPI_INACTIVE: 'Inactive',

  ZONES_TITLE: 'Farmers by Zone',

  QUICK_ACCESS: 'Quick Access',
  QA_FARM_RECORDS: 'Farm Records',
  QA_COMPLIANCE: 'Verification & Compliance',

  SEARCH_PLACEHOLDER: 'Search by name or mobile',
  FILTER_ZONE: 'Zone',
  FILTER_STATUS: 'Status',
  FILTER_TIER: 'Rating tier',
  FILTER_ALL: 'All',
  CLEAR_FILTERS: 'Clear filter',

  COL_FARMER_ID: 'Farmer ID',
  COL_FARMER_NAME: 'Farmer Name',
  COL_ZONE: 'Zone',
  COL_FARMING: 'Farming',
  COL_KYC: 'KYC',
  COL_RATING: 'Rating',
  COL_STATUS: 'Status',
  COL_ACTIONS: 'Actions',

  STATUS_ACTIVE: 'Active',
  STATUS_PENDING: 'Pending',
  STATUS_DISABLED: 'Disabled',
  STATUS_UNKNOWN: 'Unknown',
  KYC_VERIFIED: 'KYC Verified',
  KYC_PENDING: 'KYC Pending',
  KYC_REJECTED: 'KYC Rejected',
  CERT_EXPIRED: 'Certification expired',

  TIER_POOR: 'Poor',
  TIER_MODERATE: 'Moderate',
  TIER_GOOD: 'Good',
  TIER_EXCELLENT: 'Excellent',
  ratingValue: (score: number): string => `${score}/100`,

  ACTION_VIEW: 'View farmer',
  ACTION_EDIT: 'Edit farmer',

  LOADING: 'Loading…',
  ERROR_TITLE: 'This could not be loaded',
  RETRY: 'Retry',
  LOAD_MORE: 'Load more',
  EMPTY: 'No farmers yet',
  EMPTY_FILTERED: 'No farmers match this search or these filters',
  NOT_AVAILABLE_TITLE: 'Farmer list not available',
  NOT_AVAILABLE_SUBTITLE: 'Your role does not include viewing farmers.',
  count: (count: number): string => `${count} farmers`,
} as const;
