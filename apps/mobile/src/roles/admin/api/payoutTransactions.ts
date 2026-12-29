/**
 * Payout Transactions list (Accounts & Finance): GET /admin/payouts
 * (docs/openapi.yaml listPayouts, payout.view, BR-63) and the detail read
 * GET /admin/payouts/{id} (getPayoutDetail, payout.view) the payout page shows.
 *
 * Why not ./payouts.ts `listPayouts`: it types the page without the `page`
 * meta and the `summary` the server sends, so it cannot drive useCursorList or
 * the KPI cards. This module reads the documented shape: `{ items, summary,
 * page }`. Same reasoning as ./w5FarmerPayouts.ts, which does it for one farmer.
 *
 * A payout summary row carries NO produce, quantity, bank or payment mode, so
 * the screen shows the dash for those; it never invents them.
 *
 * The query key sits under the payouts module, so an approval or rejection
 * (which invalidates that module) refetches this list too. Read-only; no UI
 * imports.
 */
import type { Money } from '@tohfa/shared-types';
import type { PageMeta } from '../../../shell/api/pagination';
import { useAdminQuery, useCursorList, type CursorList } from './hooks';
import { adminGet } from './http';
import { PAYOUTS_MODULE } from './payoutsHooks';
import type { PayoutStatus } from './payouts';
import { adminKeys } from './queryKeys';

/** openapi PayoutSummary. `REJECTED` is sent by the server although the schema enum omits it. */
export interface PayoutTransactionDto {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string;
  amount: Money;
  status: PayoutStatus | 'REJECTED';
  requestedAt: string;
  requestedBy: string;
}

/** openapi PayoutListSummary: server-side counts over everything matching the filter, not just the loaded pages. */
export interface PayoutListSummaryDto {
  total: number;
  requested: number;
  pendingApproval: number;
  approved: number;
  processing: number;
  paid: number;
  failed: number;
  reversed: number;
  /** Sent by the server, not yet in the openapi schema. */
  rejected?: number | undefined;
}

export interface PayoutTransactionPage {
  items: PayoutTransactionDto[];
  summary: PayoutListSummaryDto;
  page: PageMeta;
}

export function listPayoutTransactions(cursor: string | undefined, signal?: AbortSignal): Promise<PayoutTransactionPage> {
  return adminGet<PayoutTransactionPage>('/admin/payouts', { cursor }, signal);
}

export function payoutTransactionsKey() {
  return adminKeys.scoped(PAYOUTS_MODULE, undefined, { resource: 'transactions' });
}

function keep(dto: PayoutTransactionDto): PayoutTransactionDto {
  return dto;
}

/** payout.view. Every payout, newest first, cursor paged; `firstPage.summary` carries the status counts. */
export function usePayoutTransactionList(
  options: { enabled?: boolean | undefined } = {},
): CursorList<PayoutTransactionDto, PayoutTransactionPage> {
  return useCursorList<PayoutTransactionDto, PayoutTransactionDto, PayoutTransactionPage>(
    payoutTransactionsKey(),
    (cursor, signal) => listPayoutTransactions(cursor, signal),
    keep,
    { enabled: options.enabled ?? true },
  );
}

/** One goods receipt inside a payout. The server sends these as `items` (openapi still names the array `lineItems`). */
export interface PayoutLinkedItemDto {
  id: string;
  purchaseOrderNumber: string | null;
  goodsReceiptNumber: string | null;
  produce: string | null;
  /** Decimal kg string. */
  acceptedQuantity: string | null;
  acceptedGrade: string | null;
  unitPrice: Money | null;
  purchaseValue: Money | null;
  amount: Money;
}

export interface PayoutAuditEventDto {
  id: string;
  actionCode: string;
  actorName: string | null;
  createdAt: string;
}

/** GET /admin/payouts/{id}. Carries no UTR, payment time or bank reconciliation. */
export interface PayoutDetailDto extends PayoutTransactionDto {
  farmerCode: string | null;
  /** Masked, e.g. "•••• 4821". */
  verifiedPayoutAccount: string | null;
  items?: PayoutLinkedItemDto[] | undefined;
  approver?: string | null | undefined;
  rejectionReason?: string | null | undefined;
  /** Set only while the status is FAILED (BR-356). */
  failureReason?: string | null | undefined;
  auditTrail?: PayoutAuditEventDto[] | undefined;
}

export function getPayoutDetail(payoutId: string, signal?: AbortSignal): Promise<PayoutDetailDto> {
  return adminGet<PayoutDetailDto>(`/admin/payouts/${encodeURIComponent(payoutId)}`, undefined, signal);
}

/** payout.view. */
export function usePayoutDetail(payoutId: string) {
  return useAdminQuery<PayoutDetailDto>(
    adminKeys.scoped(PAYOUTS_MODULE, undefined, { resource: 'detail', payoutId }),
    (signal) => getPayoutDetail(payoutId, signal),
  );
}
