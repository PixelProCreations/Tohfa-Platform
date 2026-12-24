/**
 * UI string catalogue for TOHFA Bank Account Management (Settings, Super Admin only; BR-331).
 *
 * Labels are copied verbatim from the Super Admin mobile screen (origin/Dev:
 * apps/mobile/src/roles/admin/screens/warehouse/profile-settings/TohfaBankAccountManagementScreen.tsx),
 * which is the source of truth. Web-only wording (IFSC format check, load error) is marked.
 */
export const BANK_STRINGS = {
  'bank.hub.title': 'Bank Account Management',
  'bank.hub.subtitle': 'Super Admin · Payout & Bank Accounts',
  'bank.kpi.total': 'Total Accounts',
  'bank.kpi.verified': 'Verified',
  'bank.kpi.pending': 'Pending Verification',
  'bank.section.accounts': 'TOHFA Bank Accounts',
  'bank.action.add': 'Add Bank Account',
  'bank.empty.title': 'No bank accounts yet',
  'bank.empty.subtitle': 'Add the first TOHFA bank account. It becomes the Primary Account.',
  'bank.load.error': 'Could not load bank accounts',
  'bank.primary.badge': 'Primary Account',
  'bank.primary.cardTitle': '{{bank}} Account',
  'bank.row.accountNo': 'A/c No: {{number}}',
  'bank.row.ifsc': 'IFSC: {{ifsc}}',
  'bank.status.verified': 'Verified',
  'bank.status.pending': 'Pending Verification',
  'bank.type.SAVINGS': 'Savings Account',
  'bank.type.CURRENT': 'Current Account',
  'bank.type.ESCROW': 'Escrow Account',

  'bank.menu.view': 'View Account Details',
  'bank.menu.edit': 'Edit Bank Details',
  'bank.menu.makePrimary': 'Make Primary Account',
  'bank.menu.remove': 'Remove bank account',
  'bank.menu.label': 'Actions for {{bank}}',

  'bank.details.title': 'Account Details',
  'bank.details.subtitle': 'Super Admin · Bank Details',
  'bank.details.info': 'Bank Account Information',
  'bank.details.holder': 'Account Holder Name',
  'bank.details.number': 'Account Number',
  'bank.details.ifsc': 'IFSC Code',
  'bank.details.branch': 'Branch',
  'bank.details.type': 'Account Type',
  'bank.details.show': 'Show account number',
  'bank.details.hide': 'Hide account number',
  'bank.details.copyIfsc': 'Copy IFSC code',
  'bank.details.verifiedTitle': 'Account Verified',
  'bank.details.verifiedBody': 'This bank account is verified and ready to receive payouts.',
  'bank.details.pendingTitle': 'Pending Verification',
  'bank.details.pendingBody': 'This bank account is currently under review by the finance operations team.',
  'bank.details.addedOn': 'Added On',
  'bank.details.verifiedOn': 'Verified On',
  'bank.details.underReview': 'Under Review',
  'bank.details.edit': 'Edit Bank Details',

  'bank.form.addTitle': 'Add Bank Account',
  'bank.form.editTitle': 'Edit Bank Details',
  'bank.form.subtitle': 'Super Admin · Account Configuration',
  'bank.form.bankName': 'Bank Name *',
  'bank.form.bankNamePlaceholder': 'Select Bank',
  'bank.form.holder': 'Account Holder Name *',
  'bank.form.holderPlaceholder': 'Enter Account Holder name',
  'bank.form.number': 'Account Number *',
  'bank.form.numberPlaceholder': 'Enter Account number',
  'bank.form.confirmNumber': 'Confirm Account Number *',
  'bank.form.confirmNumberPlaceholder': 'Re-enter Account number',
  'bank.form.ifsc': 'IFSC Code *',
  'bank.form.ifscPlaceholder': 'Enter IFSC code',
  'bank.form.findIfsc': 'Find IFSC',
  'bank.form.branch': 'Branch',
  'bank.form.branchPlaceholder': 'Enter branch (optional)',
  'bank.form.accountType': 'Account Type *',
  'bank.form.submit': 'Add Bank Account',
  'bank.form.save': 'Save Changes',
  'bank.form.saving': 'Saving…',

  'bank.picker.title': 'Select Bank',
  'bank.close': 'Close',
  'bank.cancel': 'Cancel',

  'bank.validation.title': 'Validation Error',
  'bank.validation.bankName': 'Please select or enter the Bank Name.',
  'bank.validation.holder': 'Please enter the Account Holder Name.',
  'bank.validation.number': 'Please enter a valid Account Number (8-22 digits).',
  'bank.validation.mismatch': 'Account Number and Confirm Account Number do not match.',
  'bank.validation.ifsc': 'Please enter a valid IFSC Code.',

  'bank.ifsc.title': 'IFSC Lookup',
  'bank.ifsc.empty': 'Please enter an IFSC code to search.',
  // Web-only: mobile invents a bank/branch here; there is no IFSC directory on the server.
  'bank.ifsc.valid': 'IFSC {{ifsc}} is in the correct format. Enter the bank and branch yourself.',
  'bank.ifsc.invalid': 'IFSC {{ifsc}} is not a valid IFSC code (4 letters, 0, then 6 letters or digits).',

  'bank.edit.blockedTitle': 'Details cannot be edited',
  'bank.edit.blockedBody':
    'Bank details cannot be changed after an account is added. Remove this account and add it again with the correct details.',

  'bank.added.title': 'Bank Account Added Successfully!',
  'bank.added.body': 'Your bank account has been added and is now under verification.',
  'bank.added.back': 'Back to Bank Accounts',
  'bank.added.errorTitle': 'Could not add bank account',

  'bank.primaryDialog.title': 'Make Primary Account?',
  'bank.primaryDialog.body': 'Do you want to set this bank account as your Primary Account?',
  'bank.primaryDialog.confirm': 'Make Primary',
  'bank.primaryDialog.doneTitle': 'Primary Account Updated',
  'bank.primaryDialog.doneBody': '{{bank}} is now set as the Primary Account.',
  'bank.primaryDialog.errorTitle': 'Could not update primary account',

  'bank.removeDialog.title': 'Remove Bank Account?',
  'bank.removeDialog.body': 'Are you sure you want to remove this bank account? This action cannot be undone.',
  'bank.removeDialog.warning': 'Note: If this is your Primary Account, Please set another account as Primary before removing it.',
  'bank.removeDialog.confirm': 'Remove Account',
  'bank.removeDialog.blockedTitle': 'Cannot Remove Primary Account',
  'bank.removeDialog.blockedBody': 'Please set another bank account as Primary before removing this account.',
  'bank.removeDialog.doneTitle': 'Account Removed',
  'bank.removeDialog.doneBody': '{{bank}} account has been removed.',
  'bank.removeDialog.errorTitle': 'Could not remove account',

  'bank.copy.title': 'Copied to Clipboard',
  'bank.copy.body': 'IFSC Code {{ifsc}} copied.',
} as const;

export type BankStringKey = keyof typeof BANK_STRINGS;

/** The catalogue string for `key` with each `{{name}}` replaced by `params[name]` (left as-is when absent). */
export function bt(key: BankStringKey, params: Readonly<Record<string, string | number>> = {}): string {
  return BANK_STRINGS[key].replace(/\{\{(\w+)\}\}/g, (whole, name: string) => (name in params ? String(params[name]) : whole));
}
