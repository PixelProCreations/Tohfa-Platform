/**
 * Farmer payout batches API (docs/openapi.yaml `/admin/payout-batches`):
 *   GET  /admin/payout-batches       payout.view                (cursor-paged)
 *   GET  /admin/payout-batches/{id}  payout.view
 *   POST /admin/payout-batches       payout.approve_above_10k   (Idempotency-Key)
 *
 * SPEC NOTE: the permission codes above are what
 * apps/api/src/modules/payouts/payout-batches.ts enforces today. Codes named
 * `payout.batch.view` / `payout.batch.create` do not exist in docs/rbac.json.
 *
 * DTOs mirror apps/api/src/modules/payouts/payout-batches.ts
 * (`PayoutBatchSummary`, `PayoutBatchMember`, `PayoutBatchDetail`).
 *
 * Money stays as the API's decimal string (`Money`); the screens' mappers turn
 * it into integer paise.
 *
 * Creating a batch: payouts must be REQUESTED, PENDING_APPROVAL or APPROVED and
 * not already in a batch (409 CONFLICT otherwise). The server answers 201 for a
 * new batch and 200 with the original batch when the Idempotency-Key is
 * replayed; both return the same body, so callers need not tell them apart.
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { Money } from '@tohfa/shared-types';
import type { Page } from '../../../shell/api/pagination';
import { adminGet, adminPost } from './http';

export type PayoutBatchStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface PayoutBatchSummaryDto {
  id: string;
  batchNumber: string;
  /** YYYY-MM-DD. */
  date: string;
  farmerCount: number;
  totalAmount: Money | string;
  status: PayoutBatchStatus;
  createdBy: string;
  createdAt: string;
}

export interface PayoutBatchMemberDto {
  id: string;
  payoutNumber: string;
  farmerId: string;
  farmerName: string | null;
  amount: Money | string;
  mode: string;
  status: string;
  createdAt: string;
}

export interface PayoutBatchDetailDto extends PayoutBatchSummaryDto {
  payouts: PayoutBatchMemberDto[];
}

/** `{ items, page: { nextCursor, hasMore } }`. */
export type ListPayoutBatchesResponseDto = Page<PayoutBatchSummaryDto>;

export interface ListPayoutBatchesParams {
  status?: PayoutBatchStatus | undefined;
  /** YYYY-MM-DD; must be <= `to` when both are given. */
  from?: string | undefined;
  to?: string | undefined;
  cursor?: string | undefined;
  /** 1-100, server default 20. */
  limit?: number | undefined;
}

/** POST body (additionalProperties: false). 1-200 unique payout ids. */
export interface CreatePayoutBatchDto {
  payoutIds: string[];
  /** YYYY-MM-DD; the server defaults to today. */
  batchDate?: string | undefined;
}

export function listPayoutBatches(
  params: ListPayoutBatchesParams = {},
  signal?: AbortSignal,
): Promise<ListPayoutBatchesResponseDto> {
  return adminGet<ListPayoutBatchesResponseDto>(
    '/admin/payout-batches',
    {
      status: params.status,
      from: params.from,
      to: params.to,
      cursor: params.cursor,
      limit: params.limit,
    },
    signal,
  );
}

export function getPayoutBatch(id: string, signal?: AbortSignal): Promise<PayoutBatchDetailDto> {
  return adminGet<PayoutBatchDetailDto>(`/admin/payout-batches/${encodeURIComponent(id)}`, undefined, signal);
}

/** The caller supplies the Idempotency-Key and reuses it when retrying the same submit. */
export function createPayoutBatch(
  payload: CreatePayoutBatchDto,
  idempotencyKey: string,
  signal?: AbortSignal,
): Promise<PayoutBatchDetailDto> {
  return adminPost<PayoutBatchDetailDto>('/admin/payout-batches', payload, { idempotencyKey, signal });
}
