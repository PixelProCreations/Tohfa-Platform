/**
 * UI string catalogue for the Customer Wallet screens (designs 63, 65, 66). Per root CLAUDE.md §2.7
 * strings do not live in components.
 */
import type {
  DeductionError,
  ReasonCategory,
  WalletEntryKind,
  WalletTxnStatus,
  WalletTxnType,
} from './customer-wallet.logic';

const TYPE: Readonly<Record<WalletTxnType, string>> = {
  TOP_UP: 'Top-up',
  DEBIT: 'Debit',
  REFUND: 'Refund',
  REVERSAL: 'Reversal',
};

const STATUS: Readonly<Record<WalletTxnStatus, string>> = {
  COMPLETED: 'Completed',
  PENDING: 'Pending',
  FAILED: 'Failed',
};

const ENTRY: Readonly<Record<WalletEntryKind, string>> = {
  CASH_TOP_UP: 'Cash Top-Up',
  TOP_UP: 'Top-Up',
  PURCHASE: 'Purchase',
  DEBIT: 'Debit',
  DEDUCTION: 'Deduction',
  REFUND: 'Refund',
  REVERSAL: 'Reversal',
};

const REASON: Readonly<Record<ReasonCategory, string>> = {
  WALLET_CORRECTION: 'Wallet Correction',
  DUPLICATE_TOPUP: 'Duplicate Top-up Reversal',
  ORDER_REFUND_ADJUSTMENT: 'Order Refund Adjustment',
  PENALTY_RECOVERY: 'Penalty / Damage Recovery',
  OTHER: 'Other',
};

const ERROR: Readonly<Record<DeductionError, string>> = {
  AMOUNT_REQUIRED: 'Enter an amount to deduct.',
  AMOUNT_INVALID: 'Enter a valid amount with at most 2 decimals.',
  AMOUNT_NOT_POSITIVE: 'The amount must be greater than zero.',
  AMOUNT_EXCEEDS_BALANCE: 'The amount cannot exceed the current wallet balance.',
  REASON_REQUIRED: 'Choose a reason category.',
  FISCAL_TAG_REQUIRED: 'Enter the fiscal cash tag or transaction ID.',
  DESCRIPTION_REQUIRED: 'Describe the reason for this deduction.',
  DESCRIPTION_TOO_LONG: 'The description is too long.',
  NOT_CONFIRMED: 'Tick the confirmation to continue.',
};

export const WALLET_STRINGS = {
  TYPE,
  STATUS,
  ENTRY,
  REASON,
  ERROR,
  TODAY: 'Today',
  YESTERDAY: 'Yesterday',
  DISMISS: 'Dismiss',

  // ---------- Transaction list (66.png) ----------
  LIST_TITLE: "Customer's Wallet",
  LIST_SUBTITLE: 'View customer wallet balance, top-ups, debits, refunds, reversals, and transaction history.',
  KPI_REGION: 'Wallet summary',
  KPI_LIABILITY: 'Total Liability',
  KPI_TOPUPS: 'Top-ups (Period)',
  KPI_DEBITS: 'Debits (Period)',
  KPI_REFUNDS: 'Refunds to Wallet',
  KPI_REVERSALS: 'Reversals',
  KPI_PENDING: 'Pending / Failed',
  SEARCH_LABEL: 'Search wallet transactions',
  SEARCH_PLACEHOLDER: 'Search...',
  FILTER_TOGGLE: 'Filter transactions',
  FILTER_TYPE: 'Transaction type',
  FILTER_STATUS: 'Status',
  FILTER_ALL_TYPES: 'All types',
  FILTER_ALL_STATUSES: 'All statuses',
  FILTER_CLEAR: 'Clear filters',
  transactions: (n: number): string => `${n} ${n === 1 ? 'transaction' : 'transactions'}`,
  COL_ID: 'Transaction ID',
  COL_CUSTOMER: 'Customer',
  COL_TYPE: 'Transaction Type',
  COL_AMOUNT: 'Amount',
  COL_BALANCE_AFTER: 'Balance After',
  COL_DATE: 'Date & Time',
  COL_STATUS: 'Status',
  COL_ACTIONS: 'Actions',
  EMPTY: 'No wallet transactions match these filters.',
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
  showing: (first: number, last: number, total: number): string => `Showing ${first}–${last} of ${total}`,
  viewWallet: (name: string): string => `View wallet of ${name}`,
  moreActions: (id: string): string => `More actions for ${id}`,
  MENU_VIEW_WALLET: 'View customer wallet',
  MENU_DEDUCT: 'Deduct money',
  MENU_TOPUP: 'Cash top-up',

  // ---------- Customer wallet (65.png) ----------
  WALLET_TITLE: 'Customer Wallet',
  WALLET_SUBTITLE: 'View wallet balance, summary, and transaction history for the customer.',
  BACK_TO_LIST: 'Back to wallet transactions',
  customerId: (code: string): string => `Customer ID: ${code}`,
  AVAILABLE_BALANCE: 'Available Balance',
  CASH_TOPUP: 'Cash Top-Up',
  DEDUCT_MONEY: 'Deduct Money',
  SUMMARY_TITLE: 'Wallet Summary',
  TOTAL_CREDITED: 'Total Credited',
  TOTAL_USED: 'Total Used',
  CURRENT_BALANCE: 'Current Balance',
  RECENT_TITLE: 'Recent Wallet Transactions',
  COL_TRANSACTION: 'Transaction',
  COL_REFERENCE: 'Reference / Details',
  RECENT_EMPTY: 'No wallet transactions yet.',
  deducted: (amount: string, balance: string): string =>
    `${amount} was deducted from the wallet. New balance: ${balance}.`,

  // ---------- Deduct Money (63.png) ----------
  DEDUCT_TITLE: 'Deduct Money',
  DEDUCT_SUBTITLE: "Deduct amount from customer's wallet with a valid reason and reference.",
  CURRENT_WALLET_BALANCE: 'Current Wallet Balance',
  DEDUCT_AMOUNT: 'Deduct Amount',
  AMOUNT_LABEL: 'Amount to deduct in rupees',
  RUPEE: '₹',
  AMOUNT_PLACEHOLDER: '0.00',
  PRESETS: 'Preset Amounts',
  CONFIG_DRIVEN: 'Config-driven',
  CUSTOM: 'Custom',
  REASON_CATEGORY: 'Reason Category',
  REASON_PLACEHOLDER: 'Select a reason',
  FISCAL_TAG: 'Fiscal Cash Tag / Transaction ID',
  FISCAL_TAG_PLACEHOLDER: 'FC-20261013-002',
  DESCRIPTION: 'Description / Reason',
  DESCRIPTION_PLACEHOLDER: 'Deducting ₹500 due to Order refund adjustment.',
  counter: (n: number, max: number): string => `${n} / ${max}`,
  confirmDeduct: (amount: string): string => `I confirm to deduct ${amount} from this customer's wallet.`,
  PREVIEW_TITLE: 'Balance Preview',
  DEDUCTION: 'Deduction',
  NEW_BALANCE: 'New Balance',
  CANCEL: 'Cancel',
  REVIEW: 'Review Deduction',
  REVIEW_TITLE: 'Confirm Deduction',
  REVIEW_SUB: 'Check the details below. The deduction is applied immediately and cannot be edited afterwards.',
  REVIEW_CUSTOMER: 'Customer',
  REVIEW_AMOUNT: 'Amount',
  REVIEW_REASON: 'Reason Category',
  REVIEW_TAG: 'Fiscal Cash Tag',
  REVIEW_DESCRIPTION: 'Description',
  BACK_TO_EDIT: 'Back',
  CONFIRM: 'Confirm Deduction',
  CLOSE: 'Close',
  DEDUCT_FAILED: 'The deduction could not be applied. Check the amount against the current balance and try again.',
  /** The API's single `reason` field carries category, fiscal tag and description (spec gap). */
  apiReason: (category: string, tag: string, description: string): string => `${category} · ${tag} · ${description}`,
};
