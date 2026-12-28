/**
 * UI string catalogue for the Farmer Details → Subscription tab and its success dialogs.
 *
 * Per root CLAUDE.md §2.7 user-facing strings do not live in components. The admin console has no
 * i18n framework yet, so — like the other farmer catalogues — this file is the single source of
 * truth until one exists.
 */
export const FARMER_SUBSCRIPTION_STRINGS = {
  // ---------- Tab heading ----------
  TITLE: 'Subscription',
  SUBTITLE: "Manage the farmer's subscription plan, free-tier limits, extensions and fee waivers.",

  // ---------- Current Plan ----------
  CURRENT_PLAN_TITLE: 'Current Plan',
  PLAN: 'Plan',
  STATUS: 'Status',
  PERIOD: 'Period',
  STATUS_LABEL: { ACTIVE: 'Active', EXPIRED: 'Expired', CANCELLED: 'Cancelled', WAIVED: 'Waived' } as const,
  TIER_LABEL: { FREE: 'Free plan', PAID: 'Paid plan' } as const,
  NO_SUBSCRIPTION: 'No subscription',
  EMPTY_VALUE: '—',
  period: (start: string, end: string): string => `${start} to ${end}`,

  // ---------- Free-tier Limits ----------
  FREE_TIER_TITLE: 'Free-tier Limits',
  FREE_LISTINGS: 'Free listing limit',
  LIMITS_ENFORCED: 'Limits enforced',
  YES: 'Yes',
  NO: 'No',
  NOT_CONFIGURED: 'Not configured',

  // ---------- Extend Subscription ----------
  EXTEND_TITLE: 'Extend Subscription',
  EXTEND_BY: 'Extend by',
  DURATION_30: '30 days',
  DURATION_90: '90 days',
  DURATION_365: '1 year',
  NEW_EXPIRY: 'New expiry date',
  REQUIRED_PAREN: '(required)',
  REASON: 'Reason',
  BTN_EXTEND: 'Extend Subscription',
  days: (n: number): string => (n === 1 ? '1 day' : `${n} days`),

  // ---------- Waive Fee ----------
  WAIVE_TITLE: 'Waive Fee',
  BTN_WAIVE: 'Waive Fee',

  // ---------- Load / errors ----------
  NO_ACCESS: "You do not have permission to view this farmer's subscription.",
  LOADING: 'Loading subscription…',
  LOAD_ERROR: 'The subscription could not be loaded.',
  RETRY: 'Retry',
  EXTEND_ERROR: 'The subscription could not be extended. Try again.',
  WAIVE_ERROR: 'The fee could not be waived. Try again.',

  // ---------- Success dialogs ----------
  BTN_OKAY: 'Okay',
  BTN_CLOSE: 'Close',
  EXTEND_SUCCESS_TITLE: 'Extend Subscription Successful!',
  extendSuccessSubtitle: (farmer: string): string => `${farmer}'s subscription has been extended successfully.`,
  EXTENDED_BY: 'Extended By',
  NEW_EXPIRY_DATE: 'New Expiry Date',
  WAIVE_SUCCESS_TITLE: 'Fee Waived Successfully!',
  waiveSuccessSubtitle: (farmer: string): string => `${farmer}'s subscription fee has been waived successfully.`,
  WAIVED: 'Waived',
} as const;
