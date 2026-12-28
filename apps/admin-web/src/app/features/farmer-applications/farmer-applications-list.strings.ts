/**
 * UI string catalogue for the Farmer Applications list (design SA-M3-S016).
 *
 * Per root CLAUDE.md §2.7 user-facing strings do not live in components. The admin console
 * has no i18n framework yet, so — like the other modules — this catalogue is the single
 * source of truth until one exists. Status and farming-type wording is the Super Admin mobile
 * app's (Dev: apps/mobile/src/roles/admin/i18n/farmerApps.en.json `farmerApps.status.*`).
 */
export const FARMER_APPLICATIONS_LIST_STRINGS = {
  TITLE: 'Farmer Applications',
  BREADCRUMB_DASHBOARD: 'Dashboard',
  BREADCRUMB_MODULE: 'Farmers Management',
  BREADCRUMB_CURRENT: 'Farmer Applications',
  BACK: 'Back',

  BTN_EXPORT: 'Export',
  NOT_AVAILABLE_YET: 'Not available yet',
  DASH: '—',

  SEARCH_PLACEHOLDER: 'Search by name or mobile number',
  FILTER_APPLICATION_STATUS: 'Application Status:',
  FILTER_DOCUMENT_STATUS: 'Document Status:',
  FILTER_ZONE: 'Zone:',
  FILTER_ALL: 'All',
  BTN_RESET: 'Reset',

  COL_APPLICATION_ID: 'Application ID',
  COL_APPLICANT_NAME: 'Applicant Name',
  COL_MOBILE: 'Mobile Number',
  COL_ZONE: 'Zone',
  COL_FARMING_METHOD: 'Farming Method',
  COL_SUBMITTED: 'Submitted Date',
  COL_DOCUMENT_STATUS: 'Document Status',
  COL_APPLICATION_STATUS: 'Application Status',
  COL_ACTIONS: 'Actions',

  DOC_COMPLETE: 'Complete',
  DOC_INCOMPLETE: 'Incomplete',

  // docs/openapi.yaml ApplicationStatus, worded as the mobile app words them.
  STATUS_DRAFT: 'Draft',
  STATUS_SUBMITTED: 'Submitted',
  STATUS_DOCS_REVIEW: 'Docs review',
  STATUS_FARM_VERIFICATION: 'Farm verification',
  STATUS_AUDIT: 'Audit',
  STATUS_INFO_REQUESTED: 'Info requested',
  STATUS_APPROVED: 'Approved',
  STATUS_REJECTED: 'Rejected',

  FARMING_NATURAL: 'Natural',
  FARMING_ORGANIC: 'Organic',
  FARMING_BIODYNAMIC: 'Bio-dynamic',
  FARMING_OTHERS: 'Others',

  ACTION_REVIEW: 'Review',

  // The BR-214 review timeline. Audit is not part of it (owner decision 2026-11-25).
  WORKFLOW_TITLE: 'Application Status – Workflow',
  WORKFLOW_INFO: 'How an application moves from submission to a decision',
  WF_SUBMITTED: 'Submitted',
  WF_SUBMITTED_DESC: 'New application',
  WF_DOCS_REVIEW: 'Docs review',
  WF_DOCS_REVIEW_DESC: 'Documents being verified',
  WF_INFO_REQUESTED: 'Info requested',
  WF_INFO_REQUESTED_DESC: 'Farmer to upload/clarify',
  WF_FARM_VERIFICATION: 'Farm verification',
  WF_FARM_VERIFICATION_DESC: 'FMB boundaries verified',
  WF_APPROVED: 'Approved',
  WF_APPROVED_DESC: 'TOHFA Farmer ID allocated',
  WF_REJECTED: 'Rejected',
  WF_REJECTED_DESC: 'Application not approved',

  LOADING: 'Loading applications…',
  ERROR_TITLE: 'Applications could not be loaded',
  RETRY: 'Retry',
  DENIED: 'You do not have permission to see farmer applications.',
  EMPTY: 'No farmer applications match the selected filters.',
  EMPTY_ALL: 'No farmer applications yet.',
  LOAD_MORE: 'Load more applications',
  LOADING_MORE: 'Loading…',
  /** Document status has no API filter, so it narrows only the rows already loaded. */
  DOC_FILTER_NOTE: 'Document status filters the applications loaded so far.',
  showingLoaded: (shown: number, hasMore: boolean): string =>
    hasMore ? `Showing ${shown} applications · more available` : `Showing ${shown} applications`,

  CSV_HEADER: [
    'Application ID',
    'Applicant Name',
    'Mobile Number',
    'Zone',
    'Farming Method',
    'Submitted Date',
    'Document Status',
    'Application Status',
  ] as readonly string[],
  CSV_FILE: 'farmer-applications.csv',
} as const;
