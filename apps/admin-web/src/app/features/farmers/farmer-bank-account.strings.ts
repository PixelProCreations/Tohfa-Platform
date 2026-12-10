/**
 * UI string catalogue for the Farmer -> Bank Account Details screen.
 *
 * Per root CLAUDE.md section 2.7 user-facing strings do not live in components. The admin console
 * has no i18n framework yet, so like the other farmer catalogues this file is the single source of
 * truth until one exists.
 */
export const FARMER_BANK_STRINGS = {
  TITLE: 'Bank Account Details',
  SUBTITLE: 'View bank account information, verification status, documents, and payout usage.',
  LOADING: 'Loading bank account details...',
  NOT_FOUND: 'This farmer could not be found.',
  EMPTY: 'No payout account on record',
  BACK: 'Back to Farmer Details',
  BACK_TO_DIRECTORY: 'Back to Farmers',

  // ---------- Summary ----------
  BANK_VERIFIED: 'Bank Verified',
  BANK_NOT_VERIFIED: 'Not verified',
  PRIMARY: 'Primary Payout Account',

  // ---------- Account details ----------
  DETAILS_TITLE: 'Account Details',
  HOLDER: 'Account Holder',
  FARMER_ID: 'Farmer ID',
  ACCOUNT_NUMBER: 'Account Number',
  IFSC: 'IFSC Code',
  BRANCH: 'Branch',
  ACCOUNT_TYPE: 'Account Type',
  ACCOUNT_STATUS: 'Account Status',
  VERIFICATION_STATUS: 'Verification Status',
  VERIFIED_ON: 'Verified On',
  VERIFIED_BY: 'Verified By',
  DASH: '—',
  TYPE: { SAVINGS: 'Savings', CURRENT: 'Current' } as const,
  STATUS: { ACTIVE: 'Active', INACTIVE: 'Inactive' } as const,
  VERIFIED: 'Verified',
  NOT_VERIFIED: 'Not verified',
  REVEAL_LABEL: 'Show full account number',
  HIDE_LABEL: 'Hide account number',
  /** Masked form of an account number: only the last 4 digits are shown. */
  masked: (last4: string): string => `•••• •••• ${last4}`,

  // ---------- Document ----------
  DOCUMENT_TITLE: 'Bank Passbook / Cancelled Cheque',
  DOCUMENT_VIEW: 'View Document',
  DOCUMENT_DOWNLOAD: 'Download',
  DOCUMENT_DOWNLOAD_HINT: 'Download is not available in this demo.',
  DOCUMENT_DIALOG_SUBTITLE: 'Bank proof on file',
  DOCUMENT_KIND_PDF: 'PDF',
  fileMeta: (kind: string, size: string | null): string => (size === null ? kind : `${kind} · ${size}`),

  // ---------- Payout usage ----------
  USAGE_TITLE: 'Payout Usage',
  USAGE_USED: 'Used for farmer payouts',
  USAGE_NOT_USED: 'Not used for payouts until verified',
  USAGE_NO_PAYOUT: 'No payouts made yet',
  lastPayout: (id: string, amount: string, date: string): string => `Last payout: ${id} · ${amount} · ${date}`,
} as const;
