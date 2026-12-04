/**
 * UI string catalogue for Expenses (design 69), Add Expense (31) and Expense Detail (70). Per root
 * CLAUDE.md §2.7 strings do not live in components.
 */
import type { DraftError, DraftField, ExpenseCategory, ExpenseStatus, PaymentMethod, SummaryBucket, TimelineKind } from './expenses.logic';

const CATEGORY: Readonly<Record<ExpenseCategory, string>> = {
  TRANSPORT: 'Transport',
  LOADING: 'Loading',
  UNLOADING: 'Unloading',
  LOADING_UNLOADING: 'Loading / Unloading',
  UTILITIES: 'Utilities',
  MAINTENANCE: 'Maintenance',
  OTHER: 'Other',
};

const BUCKET: Readonly<Record<SummaryBucket, string>> = {
  TRANSPORT: 'Transport',
  LOADING: 'Loading',
  UNLOADING: 'Unloading',
  UTILITIES: 'Utilities',
  OTHER: 'Other',
};

const STATUS: Readonly<Record<ExpenseStatus, string>> = {
  RECORDED: 'Recorded',
  PENDING: 'Pending',
  APPROVED: 'Approved',
  CANCELLED: 'Cancelled',
};

/** List column / detail value. */
const METHOD: Readonly<Record<PaymentMethod, string>> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK: 'Bank Transfer',
};

/** The modal's pill labels (31). */
const METHOD_PILL: Readonly<Record<PaymentMethod, string>> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK: 'Bank',
};

const TIMELINE: Readonly<Record<TimelineKind, string>> = {
  CREATED: 'Expense Created',
  RECORDED: 'Recorded',
  EDITED: 'Edited',
  CANCELLED: 'Cancelled',
};

const FIELD: Readonly<Record<DraftField, string>> = {
  category: 'Expense category',
  date: 'Expense date',
  amount: 'Amount',
  description: 'Description',
  paymentMethod: 'Payment method',
  vendor: 'Vendor / Payee',
};

function errorText(field: DraftField, error: DraftError): string {
  switch (error) {
    case 'REQUIRED':
      return field === 'category' || field === 'paymentMethod' ? `Select a ${FIELD[field].toLowerCase()}.` : `${FIELD[field]} is required.`;
    case 'INVALID_DATE':
      return 'Enter a real calendar date.';
    case 'FUTURE_DATE':
      return 'The expense date cannot be in the future.';
    case 'INVALID_AMOUNT':
      return 'Enter an amount in rupees with at most 2 decimals (up to 10 digits).';
    case 'NOT_POSITIVE':
      return 'The amount must be greater than ₹0.';
    case 'TOO_LONG':
      return `${FIELD[field]} is too long.`;
  }
}

export const EXPENSES_STRINGS = {
  NOT_AVAILABLE: '—',
  CATEGORY,
  BUCKET,
  STATUS,
  METHOD,
  METHOD_PILL,
  TIMELINE,
  errorText,

  // ---------- List (69) ----------
  LIST_TITLE: 'Expenses',
  VIEW_REVENUE: 'View Revenue',
  WAREHOUSE_LABEL: 'Warehouse',
  ADD_EXPENSE: 'Add Expense',
  KPI_REGION: 'Expense summary',
  KPI_TODAY: "Today's Expenses",
  KPI_MONTH: 'This Month',
  KPI_PENDING: 'Pending',
  KPI_APPROVED: 'Approved',
  CATEGORIES_TITLE: 'Expense Categories Summary',
  SEARCH: 'Search expenses',
  SEARCH_PLACEHOLDER: 'Expense ID, Voucher, Vendor...',
  ALL_CATEGORIES: 'All Categories',
  ALL_STATUS: 'All Status',
  DATE_RANGE: 'Date range',
  DATE_FROM: 'From',
  DATE_TO: 'To',
  ALL_DATES: 'All dates',
  CLEAR_DATES: 'Clear',
  DONE: 'Done',
  EXPORT: 'Export',
  CSV_FILE: 'expenses.csv',
  COL_NO: '#',
  COL_ID: 'Expense ID',
  COL_DATE: 'Date',
  COL_CATEGORY: 'Category',
  COL_DESCRIPTION: 'Description / Vendor',
  COL_WAREHOUSE: 'Warehouse',
  COL_METHOD: 'Payment Method',
  COL_AMOUNT: 'Amount',
  COL_STATUS: 'Status',
  COL_ACTION: 'Action',
  PREVIOUS: 'Previous',
  NEXT: 'Next',
  EMPTY: 'No expenses match these filters.',
  showing: (first: number, last: number, total: number): string => `Showing ${first} – ${last} of ${total} expenses`,
  viewExpense: (id: string): string => `View expense ${id}`,
  moreActions: (id: string): string => `More actions for ${id}`,
  MENU_VIEW: 'View Details',
  MENU_EDIT: 'Edit',
  MENU_CANCEL: 'Cancel Expense',
  saved: (id: string): string => `Expense ${id} recorded.`,
  updated: (id: string): string => `Expense ${id} updated.`,
  cancelled: (id: string): string => `Expense ${id} cancelled.`,
  confirmCancel: (id: string): string => `Cancel expense ${id}? It will no longer count toward the totals.`,
  DISMISS: 'Dismiss',
  MOCK_NOTE: 'Edit and Cancel are demo-only: the API records expenses but has no edit or cancel endpoint (BR-62).',

  // ---------- Modal (31) ----------
  MODAL_ADD_TITLE: 'Add Expense',
  MODAL_EDIT_TITLE: 'Edit Expense',
  CLOSE: 'Close',
  SECTION_INFO: 'Expense Information',
  LABEL_CATEGORY: 'Expense Category',
  SELECT_CATEGORY: 'Select Category',
  LABEL_DATE: 'Expense Date',
  LABEL_AMOUNT: 'Amount',
  CURRENCY: '₹',
  AMOUNT_PLACEHOLDER: '0',
  LABEL_DESCRIPTION: 'Description',
  DESCRIPTION_PLACEHOLDER: 'What was this expense for?',
  SECTION_PAYMENT: 'Payment Information',
  SECTION_VENDOR: 'Vendor / Payee',
  VENDOR_PLACEHOLDER: 'Optional – e.g. Coonoor Transport Co.',
  SECTION_DOCUMENT: 'Supporting Document',
  TAKE_PHOTO: 'Take a photo of the receipt',
  CHOOSE_IMAGE: 'Choose a receipt image or PDF',
  REMOVE_DOCUMENT: 'Remove document',
  CANCEL: 'Cancel',
  SAVE: 'Save Expense',
  SAVE_CHANGES: 'Save Changes',
  FIX_ERRORS: 'Please correct the highlighted fields.',
  SAVE_FAILED: 'The expense could not be saved. Please try again.',

  // ---------- Detail (70) ----------
  DETAIL_TITLE: 'Expense Detail',
  BACK: 'Back to expenses',
  SUMMARY_TITLE: 'Expense Summary',
  DETAILS_TITLE: 'Expense Details',
  LBL_ID: 'Expense ID',
  LBL_AMOUNT: 'Amount',
  LBL_CATEGORY: 'Category',
  LBL_DATE: 'Date',
  LBL_DESCRIPTION: 'Description',
  LBL_METHOD: 'Payment Method',
  LBL_VENDOR: 'Vendor / Payee',
  LBL_WAREHOUSE: 'Warehouse',
  LBL_CREATED_BY: 'Created By',
  RECEIPT_TITLE: 'Receipt',
  SUPPORTING_DOCUMENT: 'Supporting Document',
  NO_DOCUMENT: 'No document attached',
  VIEW: 'View',
  DOWNLOAD: 'Download',
  TIMELINE_TITLE: 'Timeline',
  ACTIONS_TITLE: 'Actions',
  ACTION_EDIT: 'Edit',
  ACTION_CANCEL: 'Cancel',
  ACTION_VIEW_RECEIPT: 'View Receipt',
  RECEIPT_DIALOG: 'Receipt',
  RECEIPT_PREVIEW_NOTE: 'Demo data: the document itself is not stored, so this shows the voucher details.',
  RECEIPT_FILE: 'File',
  voucherFile: (id: string): string => `${id}-voucher.txt`,
  voucherText: (lines: ReadonlyArray<readonly [string, string]>): string => lines.map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n',
} as const;
