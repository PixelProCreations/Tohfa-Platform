/**
 * UI string catalogue for the Stock Adjustment screens (BR-37). Per root CLAUDE.md §2.7 strings do
 * not live in components. Wording follows the mobile admin catalogue (`stockAdj.*`, `stockShared.*`).
 */
import type { AdjustmentDirection, AdjustmentDraftError, StockAdjustmentStatus, StockAdjustmentType } from './stock-adjustments.logic';

const STATUS: Readonly<Record<StockAdjustmentStatus, string>> = {
  PENDING: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

const TYPE: Readonly<Record<StockAdjustmentType, string>> = {
  DAMAGE: 'Damage',
  SHRINKAGE: 'Shrinkage',
  COUNT_CORRECTION: 'Count correction',
  EXPIRY: 'Expiry',
};

const DIRECTION: Readonly<Record<AdjustmentDirection, string>> = {
  remove: 'Remove stock',
  add: 'Add stock',
};

const GRADES: Readonly<Record<string, string>> = {
  GRADE_1: 'Grade 1',
  GRADE_2: 'Grade 2',
  GRADE_3: 'Grade 3',
  REJECT: 'Reject',
};

const DRAFT_ERRORS: Readonly<Record<AdjustmentDraftError, string>> = {
  BATCH_REQUIRED: 'Choose the batch to adjust.',
  QTY_INVALID: 'Enter a quantity above zero in kg, with at most 3 decimals.',
  QTY_ABOVE_AVAILABLE: 'You cannot remove more than the batch holds.',
  DIRECTION_NOT_ALLOWED: 'This type can only remove stock.',
  REASON_TOO_SHORT: 'Write a reason of at least 5 characters.',
  REASON_TOO_LONG: 'The reason can be at most 500 characters.',
};

/** Domain error codes (docs/openapi.yaml Problem) the adjustment routes can return, as sentences. */
const PROBLEMS: Readonly<Record<string, string>> = {
  SELF_APPROVAL_FORBIDDEN: 'You raised this adjustment, so another admin must approve or reject it.',
  INVALID_STATE_TRANSITION: 'This adjustment has already been decided. Its current status is shown below.',
  STOCK_UNAVAILABLE: 'The batch no longer holds enough stock for this adjustment.',
  IDEMPOTENCY_KEY_REUSED: 'This request was already sent with different details. Reload and try again.',
  FORBIDDEN: 'You do not have permission to do that.',
  NOT_FOUND: 'This was not found, or is outside your warehouse.',
  VALIDATION_FAILED: 'The server rejected the details. Check them and try again.',
};

export const STOCK_ADJUSTMENTS_STRINGS = {
  NOT_AVAILABLE: '—',
  STATUS,
  TYPE,
  DIRECTION,
  DRAFT_ERRORS,
  STATUS_UNKNOWN: 'Status not known',
  TYPE_UNKNOWN: 'Other',
  grade: (code: string): string => GRADES[code] ?? code,
  product: (name: string, grade: string): string => `${name} · ${grade}`,
  kg: (value: string): string => `${value} kg`,
  problem: (code: string | null, fallback: string): string => (code !== null ? PROBLEMS[code] : undefined) ?? fallback,
  OTHER_WAREHOUSE: 'Another warehouse',
  RETRY: 'Try again',
  NO_PERMISSION: 'You do not have permission to view stock adjustments.',

  // ---------- History ----------
  LIST_TITLE: 'Stock Adjustments',
  NEW: 'New Adjustment',
  BACK_TO_INVENTORY: 'Back to Inventory',
  FILTER_STATUS: 'Filter by status',
  ALL: 'All',
  WAREHOUSE: 'Warehouse',
  ALL_WAREHOUSES: 'All warehouses',
  LOADING: 'Loading adjustments…',
  LOAD_FAILED: 'Adjustments could not be loaded.',
  EMPTY: 'No adjustments in this status.',
  LOAD_MORE: 'Load more',
  showing: (loaded: number, total: number): string => `Showing ${loaded} of ${total}`,
  COL_REFERENCE: 'Reference',
  COL_BATCH: 'Batch',
  COL_PRODUCT: 'Product',
  COL_TYPE: 'Type',
  COL_QUANTITY: 'Quantity',
  COL_RAISED: 'Raised',
  COL_RAISED_BY: 'Requested by',
  COL_STATUS: 'Status',
  open: (ref: string): string => `Open adjustment ${ref}`,

  // ---------- Request ----------
  /** The batch detail's button (mobile `stockAdj.batch.adjust`). */
  ADJUST_STOCK: 'Adjust Stock',
  REQUEST_TITLE: 'Stock Adjustment Request',
  BACK_TO_LIST: 'Back to Stock Adjustments',
  BATCH: 'Batch',
  BATCH_PLACEHOLDER: 'Choose a batch',
  BATCHES_LOADING: 'Loading batches…',
  BATCHES_FAILED: 'Batches could not be loaded.',
  NO_BATCHES: 'No active batches with stock in this warehouse.',
  PRESET_BATCH_FAILED: 'The batch you came from could not be loaded. Choose a batch below.',
  LOAD_MORE_BATCHES: 'Load more batches',
  batchOption: (code: string, product: string, available: string): string => `${code} · ${product} · ${available}`,
  STORAGE_LOCATION: 'Storage location',
  ON_SHELF: 'On the shelf now',
  TYPE_LABEL: 'Type',
  DIRECTION_LABEL: 'Direction',
  QTY_LABEL: 'Quantity (kg)',
  QTY_PLACEHOLDER: '0.000',
  REASON_LABEL: 'Reason',
  REASON_PLACEHOLDER: 'Why the stock needs adjusting (at least 5 characters)',
  REQUEST_NOTE:
    'Nothing changes on submit. The adjustment waits for another admin to approve it, and only then is it written to the stock ledger.',
  SUBMIT: 'Submit Adjustment Request',
  SUBMITTING: 'Submitting…',
  CANCEL: 'Cancel',
  CREATE_FAILED: 'The adjustment could not be submitted. Try again.',
  CREATE_UNKNOWN:
    'We could not confirm that the adjustment was recorded. Submit again without changing the form: the same request is never recorded twice.',

  // ---------- Detail ----------
  DETAIL_TITLE: 'Stock Adjustment',
  DETAIL_LOADING: 'Loading the adjustment…',
  DETAIL_FAILED: 'The adjustment could not be loaded.',
  DETAIL_NOT_FOUND: 'This adjustment could not be found.',
  SUMMARY: 'Adjustment summary',
  DECIDED: 'Decided',
  APPROVED_BY: 'Approved by',
  rejectionReason: (text: string): string => `Rejected: ${text}`,
  PENDING_NOTE: 'Waiting for approval. Stock has not changed yet.',
  APPROVED_NOTE: 'Approved and written to the stock ledger.',
  NO_APPROVE_PERMISSION: 'Another admin with approval rights decides this adjustment.',
  APPROVE: 'Approve',
  APPROVE_CONFIRM_TITLE: 'Approve this adjustment?',
  approveConfirmBody: (qty: string, batch: string): string =>
    `${qty} will be written to the stock ledger for batch ${batch}.`,
  REJECT: 'Reject',
  REJECT_REASON_LABEL: 'Reason for rejecting',
  REJECT_REASON_PLACEHOLDER: 'Tell the requester why',
  CONFIRM_REJECT: 'Confirm Reject',
  KEEP: 'Keep',
  APPROVED_NOTICE: 'Adjustment approved and written to the stock ledger.',
  REJECTED_NOTICE: 'Adjustment rejected. No stock moved.',
  ACTION_FAILED: 'That did not work. Try again.',
  ACTION_UNKNOWN: 'We could not confirm the result. Try again: the same decision is never applied twice.',
  VIEW_LEDGER: 'View Stock Ledger',
  VIEW_COUNT: 'View Count',
} as const;
