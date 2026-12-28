/**
 * Strings the Workforce & Staff host shares across views, mirrored from the Super Admin mobile
 * catalogue (origin/Dev apps/mobile/src/roles/admin/i18n/en.json `staff.common.*`, `staff.denied.*`).
 * Each view's own strings live in its feature file (workforce-staff.strings.ts,
 * workforce-attendance.strings.ts, workforce-roles.strings.ts).
 */
export const WORKFORCE_STRINGS = {
  'workforce.title': 'Staff & Admin Accounts',
  'workforce.back': 'Back',
  'staff.common.apply': 'Apply',
  'staff.common.cancel': 'Cancel',
  'staff.common.close': 'Close',
  'staff.common.loadMore': 'Load more',
  'staff.common.none': '—',
  'staff.common.save': 'Save',
  'staff.denied.title': 'Not available',
  'staff.denied.roster': 'Your role does not include the warehouse staff list.',
  'staff.denied.manage': 'Your role cannot add or edit warehouse staff.',
  'staff.denied.attendance': 'Your role does not include staff attendance.',
  'staff.denied.screen': 'Your account does not have permission to open this screen.',
} as const;

export type WorkforceStringKey = keyof typeof WORKFORCE_STRINGS;
