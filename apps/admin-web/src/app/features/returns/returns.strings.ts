/**
 * UI string catalogue for Returns, RMA & Refunds (design 35) and Return Detail (design 34). Per root
 * CLAUDE.md §2.7 strings do not live in components.
 */
import type { IssueCategory, Resolution, ReturnChannel, ReturnStatus, TimelineKind } from './returns.logic';

const STATUS: Readonly<Record<ReturnStatus, string>> = {
  PENDING_REVIEW: 'Pending Review',
  APPROVED: 'Approved',
  APPROVED_REFUNDED: 'Approved · Refunded',
  REFUNDED: 'Refunded',
  PROCESSING: 'Processing',
  REJECTED: 'Rejected',
};

/** The detail header calls a pending return "Under Review" (design 34). */
const DETAIL_STATUS: Readonly<Record<ReturnStatus, string>> = { ...STATUS, PENDING_REVIEW: 'Under Review' };

const CHANNEL: Readonly<Record<ReturnChannel, string>> = {
  B2B: 'B2B',
  HORECA: 'HORECA',
  ONLINE: 'Online',
  MARKET_SALE: 'Market Sale',
  DIRECT_SALE: 'Direct Sale',
};

/** Design 34's "Sales Channel" wording on the order card. */
const ORDER_CHANNEL: Readonly<Record<ReturnChannel, string>> = {
  B2B: 'B2B Order',
  HORECA: 'HORECA Order',
  ONLINE: 'Online Order',
  MARKET_SALE: 'Market Sale',
  DIRECT_SALE: 'Direct Sale',
};

const ISSUE: Readonly<Record<IssueCategory, string>> = {
  DAMAGED: 'Damaged',
  SPOILED: 'Spoiled',
  WRONG_ITEM: 'Wrong Item',
  SHORT_QUANTITY: 'Short Quantity',
};

const RESOLUTION: Readonly<Record<Resolution, string>> = {
  REFUND: 'Refund',
  REPLACEMENT: 'Replacement',
  WALLET_CREDIT: 'Wallet Credit',
};

const TIMELINE: Readonly<Record<TimelineKind, string>> = {
  ISSUE_REPORTED: 'Issue Reported',
  RMA_CREATED: 'RMA Created',
  ASSIGNED: 'Assigned for Review',
  INSPECTION_PENDING: 'Inspection Pending',
  APPROVED: 'Return Approved',
  REJECTED: 'Return Rejected',
};

export const RETURNS_STRINGS = {
  NOT_AVAILABLE: '—',
  STATUS,
  DETAIL_STATUS,
  CHANNEL,
  ORDER_CHANNEL,
  ISSUE,
  RESOLUTION,
  TIMELINE,

  // ---------- List (design 35) ----------
  TITLE: 'Returns, RMA & Refunds',
  SUBTITLE: 'Review return requests, track approvals and manage customer refunds.',
  KPI_REGION: 'Returns summary',
  KPI_TOTAL: 'Total Returns',
  KPI_PENDING: 'Pending Review',
  KPI_APPROVED: 'Approved',
  KPI_REFUNDED: 'Refunded',
  KPI_REJECTED: 'Rejected',
  FILTERS_REGION: 'Return filters',
  SEARCH_LABEL: 'Search returns',
  SEARCH_PLACEHOLDER: 'Search by RMA ID, Sale ID, customer, product...',
  FILTER_STATUS: 'Status',
  FILTER_DATE: 'Date Range',
  FILTER_CHANNEL: 'Sales Channel',
  FILTER_WAREHOUSE: 'Warehouse',
  summaryLine: (total: number, pending: number): string => `${total} returns · ${pending} pending review`,
  COL_RMA: 'RMA ID',
  COL_SALE: 'Sale ID',
  COL_CUSTOMER: 'Customer',
  COL_CHANNEL: 'Channel',
  COL_PRODUCT: 'Product',
  COL_QTY: 'Qty',
  COL_REFUND: 'Refund Amount',
  COL_DATE: 'Request Date',
  COL_STATUS: 'Status',
  COL_ACTION: 'Action',
  kg: (n: number): string => `${n} kg`,
  VIEW_DETAILS: 'View Details',
  viewReturn: (id: string): string => `View details of ${id}`,
  EMPTY: 'No returns match these filters.',
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
  showing: (first: number, last: number, total: number): string => `Showing ${first}–${last} of ${total} returns`,

  // ---------- Detail (design 34) ----------
  DETAIL_TITLE: 'Return Detail',
  BACK: 'Back to Returns',
  CARD_CUSTOMER: 'Customer',
  customerLine: (id: string, mobile: string): string => `${id} · ${mobile}`,
  CARD_ORDER: 'Order',
  ORDER_ID: 'Order ID',
  ORDER_DATE: 'Order Date',
  WAREHOUSE: 'Warehouse',
  SALES_CHANNEL: 'Sales Channel',
  PAYMENT_STATUS: 'Payment Status',
  PAID: 'Paid',
  UNPAID: 'Unpaid',
  CARD_PRODUCT: 'Product',
  PRODUCT: 'Product',
  GRADE: 'Grade',
  QTY_PURCHASED: 'Quantity Purchased',
  UNIT_PRICE: 'Unit Price',
  LINE_TOTAL: 'Line Total',
  kgUpper: (n: number): string => `${n} KG`,
  perKg: (price: string): string => `${price} / KG`,
  CARD_ISSUE: 'Return / Issue Information',
  ISSUE_CATEGORY: 'Issue Category',
  REPORTED_DATE: 'Reported Date',
  DESCRIPTION: 'Description',
  CARD_EVIDENCE: 'Customer Evidence',
  EVIDENCE_PHOTO: 'Evidence photo',
  EVIDENCE_OR: 'or',
  EVIDENCE_BROWSE: 'browse files',
  CARD_TICKET: 'Ticket Information',
  ISSUE_TICKET: 'Issue Ticket',
  RMA_ID: 'RMA ID',
  CARD_RETURN_QTY: 'Return Quantity',
  REQUESTED_RETURN_QTY: 'Requested Return Quantity',
  CARD_RESOLUTION: 'Requested Resolution',
  CARD_TIMELINE: 'Timeline',
  APPROVE: 'Approval',
  REJECT: 'Reject',

  // ---------- Confirm dialog (no design image) ----------
  approveTitle: (id: string): string => `Approve ${id}?`,
  rejectTitle: (id: string): string => `Reject ${id}?`,
  APPROVE_BODY: 'The return is approved and moves on to refund processing. This cannot be undone.',
  REJECT_BODY: 'The customer is told the return was rejected. This cannot be undone.',
  CANCEL: 'Cancel',
  CONFIRM_APPROVE: 'Approve Return',
  CONFIRM_REJECT: 'Reject Return',

  // ---------- Toasts ----------
  DISMISS: 'Dismiss',
  approved: (id: string): string => `${id} approved.`,
  rejected: (id: string): string => `${id} rejected.`,
  DECISION_FAILED: 'This return has already been decided.',
} as const;
