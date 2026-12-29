import { z } from 'zod';
import { CURSOR_TAGS, decodeKeysetCursor } from '../../http/keysetCursor.js';

// ---------------------------------------------------------------------------
// Shared
// ---------------------------------------------------------------------------

export const payoutModes = ['UPI', 'IMPS', 'NEFT'] as const;
export type PayoutMode = (typeof payoutModes)[number];

export const payoutStatuses = [
  'REQUESTED',
  'PENDING_APPROVAL',
  'APPROVED',
  'PROCESSING',
  'PAID',
  'FAILED',
  'REVERSED',
  'REJECTED',
] as const;
export type PayoutStatus = (typeof payoutStatuses)[number];

export const ageBuckets = ['D0_7', 'D8_15', 'D16_30', 'D30_PLUS'] as const;
export type AgeBucket = (typeof ageBuckets)[number];

// ---------------------------------------------------------------------------
// GET /admin/payout-dues
// ---------------------------------------------------------------------------

export const exportPayoutsQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
});
export type ExportPayoutsQuery = z.infer<typeof exportPayoutsQuerySchema>;

export const payoutDuesQuerySchema = z.object({
  farmerId: z.string().uuid().optional(),
  ageBucket: z.enum(ageBuckets).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z.string().optional(),
});
export type PayoutDuesQuery = z.infer<typeof payoutDuesQuerySchema>;

export interface PayoutDue {
  id: string;
  farmerId: string;
  tohfaFarmerId: string | null;
  farmerName: string;
  purchaseOrderId: string;
  goodsReceiptId: string | null;
  amountDue: string;
  dueSince: string;
  ageDays: number;
  ageBucket: AgeBucket;
}

export interface PayoutDuesTotals {
  totalDue: string;
  farmerCount: number;
}

// ---------------------------------------------------------------------------
// POST /admin/payouts
// ---------------------------------------------------------------------------

export const payoutItemInputSchema = z.object({
  goodsReceiptId: z.string().uuid(),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Must be a decimal string e.g. "500.00"'),
});
export type PayoutItemInput = z.infer<typeof payoutItemInputSchema>;

export const createPayoutSchema = z.object({
  farmerId: z.string().uuid(),
  amount: z.string().regex(/^\d+(\.\d{1,2})?$/, 'Must be a decimal string e.g. "500.00"'),
  mode: z.enum(payoutModes),
  bankAccountId: z.string().uuid().optional(),
  dueIds: z.array(z.string().uuid()).optional(),
  items: z.array(payoutItemInputSchema).optional(),
  remarks: z.string().max(300).optional(),
});
export type CreatePayoutInput = z.infer<typeof createPayoutSchema>;

// ---------------------------------------------------------------------------
// POST /admin/payouts/{id}/approve
// ---------------------------------------------------------------------------

export const approvePayoutSchema = z.object({
  note: z.string().max(500).optional(),
});
export type ApprovePayoutInput = z.infer<typeof approvePayoutSchema>;

export const rejectPayoutSchema = z.object({
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters.').max(500),
});
export type RejectPayoutInput = z.infer<typeof rejectPayoutSchema>;

export const intimatePayoutSchema = z.object({
  note: z.string().trim().max(500).optional(),
});
export type IntimatePayoutInput = z.infer<typeof intimatePayoutSchema>;

// ---------------------------------------------------------------------------
// POST /admin/payouts/{id}/mark-paid  (BR-250)
// ---------------------------------------------------------------------------

/**
 * Strict: the admin records a fact about a transfer already made at the bank.
 * Nothing about the payout itself (amount, farmer, account) can ride along.
 */
export const markPayoutPaidSchema = z
  .object({
    bankReference: z.string().trim().min(1, 'Bank reference (UTR) is required.').max(64),
    paidAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
export type MarkPayoutPaidInput = z.infer<typeof markPayoutPaidSchema>;

export const bulkCreatePayoutsSchema = z.object({
  items: z.array(createPayoutSchema).min(1).max(50),
});
export type BulkCreatePayoutsInput = z.infer<typeof bulkCreatePayoutsSchema>;

export interface IntimatePayoutResponse {
  payoutId: string;
  payoutNumber: string;
  farmerId: string;
  status: PayoutStatus;
  intimatedAt: string;
  intimatedBy: string;
  note: string | null;
}

export interface BulkCreatePayoutsResponse {
  batchId: string;
  createdCount: number;
  totalAmount: string;
  items: PayoutResponse[];
}

// ---------------------------------------------------------------------------
// Response shape
// ---------------------------------------------------------------------------

export interface PayoutResponse {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string;
  amount: string;
  mode: PayoutMode;
  status: PayoutStatus;
  requiresDualApproval: boolean;
  initiatedBy: string;
  approvedBy: string[];
  approvedAt: string | null;
  gatewayPayoutId: string | null;
  failureReason: string | null;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  intimatedAt?: string | null;
  paidAt: string | null;
  /** BR-250: bank transfer reference (UTR) recorded when the payout was marked PAID. */
  bankReference?: string | null;
  /** BR-250: the admin who marked the payout PAID; null for a gateway-settled payout. */
  paidBy?: string | null;
  remarks: string | null;
  createdAt: string;
  updatedAt: string | null;
}

// ---------------------------------------------------------------------------
// GET /admin/payouts (list) & GET /admin/payouts/{id} (detail) - P0-40
// ---------------------------------------------------------------------------

export const listPayoutsQuerySchema = z.object({
  status: z.enum(payoutStatuses).optional(),
  farmerId: z.string().uuid().optional(),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z
    .string()
    .max(512)
    .refine((raw) => decodeKeysetCursor(CURSOR_TAGS.adminPayouts, raw) !== null, { message: 'Invalid cursor.' })
    .optional(),
});
export type ListPayoutsQuery = z.infer<typeof listPayoutsQuerySchema>;

export interface PayoutListItem {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string;
  amount: string;
  status: PayoutStatus;
  requestedAt: string;
  requestedBy: string;
}

export interface PayoutListSummary {
  total: number;
  requested: number;
  pendingApproval: number;
  approved: number;
  processing: number;
  paid: number;
  failed: number;
  reversed: number;
  rejected: number;
}

export interface ListPayoutsResponse {
  items: PayoutListItem[];
  summary: PayoutListSummary;
  page: {
    nextCursor: string | null;
    hasMore: boolean;
  };
  nextCursor: string | null;
  hasMore: boolean;
}

export const payoutIdParamSchema = z.object({
  id: z.string().uuid(),
});
export type PayoutIdParam = z.infer<typeof payoutIdParamSchema>;

export interface PayoutLinkedItem {
  id: string;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  goodsReceiptId: string;
  goodsReceiptNumber: string | null;
  produce: string | null;
  acceptedQuantity: string | null;
  acceptedGrade: string | null;
  unitPrice: string | null;
  purchaseValue: string | null;
  amount: string;
}

export interface PayoutAuditEvent {
  id: string;
  actionCode: string;
  actorId: string;
  actorName: string | null;
  outcome: string;
  createdAt: string;
  details: unknown;
}

/** One recorded approval of a payout (payout_approvals), oldest first. */
export interface PayoutApprovalEntry {
  approverId: string;
  approverName: string | null;
  approverRoleCode: string;
  approvedAt: string;
}

export interface PayoutDetailResponse extends PayoutListItem {
  /**
   * BR-31: true when the amount is above the dual-approval threshold, decided by the
   * server when the payout was created. A client reads this instead of comparing
   * the amount against its own copy of the threshold.
   */
  requiresDualApproval: boolean;
  /** The initiator's user id; BR-31 forbids this user approving. */
  initiatedBy: string | null;
  /** Every approval recorded so far (distinct approvers, never the initiator). */
  approvals: PayoutApprovalEntry[];
  mode: string | null;
  gatewayPayoutId: string | null;
  paidAt: string | null;
  bankReference: string | null;
  farmerContact: string | null;
  farmerCode: string | null;
  verifiedPayoutAccount: string | null;
  purchaseOrderId: string | null;
  purchaseOrderNumber: string | null;
  goodsReceiptId: string | null;
  goodsReceiptNumber: string | null;
  produce: string | null;
  acceptedQuantity: string | null;
  acceptedGrade: string | null;
  unitPrice: string | null;
  purchaseValue: string | null;
  items: PayoutLinkedItem[];
  netPayableAmount: string;
  approvedAdjustments: string;
  calculationReference: string;
  approvalStatus: string;
  approver: string | null;
  /** Why an admin rejected the payout. Never an approval note and never a gateway failure (BR-31, BR-356). */
  rejectionReason: string | null;
  /** Why the transfer failed; set only while the status is FAILED (BR-356). */
  failureReason: string | null;
  auditTrail: PayoutAuditEvent[];
}

// ---------------------------------------------------------------------------
// GET /farmers/me/payouts (BR-356)
// ---------------------------------------------------------------------------

export const listMyPayoutsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(20),
  cursor: z
    .string()
    .max(512)
    .refine((raw) => decodeKeysetCursor(CURSOR_TAGS.farmerPayouts, raw) !== null, { message: 'Invalid cursor.' })
    .optional(),
});
export type ListMyPayoutsQuery = z.infer<typeof listMyPayoutsQuerySchema>;

/** What a farmer sees of their own payout: an allow-list, so no approver, initiator or approval note. */
export interface FarmerPayout {
  id: string;
  payoutNumber: string;
  amount: string;
  status: PayoutStatus;
  mode: string | null;
  accountLast4: string | null;
  requestedAt: string;
  paidAt: string | null;
  bankReference: string | null;
  failureReason: string | null;
  rejectionReason: string | null;
}

export interface ListMyPayoutsResponse {
  items: FarmerPayout[];
  page: { nextCursor: string | null; hasMore: boolean };
}
