/**
 * Unified approvals inbox API (docs/openapi.yaml `/admin/approvals`):
 *   GET /admin/approvals   admin.approvals.view
 *
 * Read-only. One merged, newest-first list across payouts, listings, farmer
 * applications, returns, expenses and farmer documents; the server applies the
 * caller's warehouse scope to the scoped types (listing, return, expense).
 *
 * DTOs mirror apps/api/src/modules/approvals/approvals.ts
 * (`ApprovalInboxItem`, `ApprovalsInboxResponse`) field for field.
 *
 * `totals` is the number of rows each type returned for this request (capped
 * by `limit`), NOT a count of everything pending on the server.
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { Money } from '@tohfa/shared-types';
import { adminGet } from './http';

export type ApprovalType = 'payout' | 'listing' | 'application' | 'return' | 'expense' | 'document';

/** Query `status`: only items awaiting a decision, or every item. */
export type ApprovalStatusFilter = 'pending' | 'all';

export interface ApprovalInboxItemDto {
  type: ApprovalType;
  id: string;
  title: string;
  /** The source row's own status (payout status, listing status, ...). */
  status: string;
  submittedBy: string | null;
  submittedAt: string;
  /** Present only for payout and expense items. Decimal string, never a float. */
  amount?: Money | string | null;
}

export interface ApprovalsInboxResponseDto {
  items: ApprovalInboxItemDto[];
  totals: Record<ApprovalType, number>;
}

export interface ListApprovalsParams {
  /** Narrow to these types; omitted means all six. Sent comma-separated. */
  types?: readonly ApprovalType[] | undefined;
  /** Server default 'pending'. */
  status?: ApprovalStatusFilter | undefined;
  /** 1-100, server default 50. */
  limit?: number | undefined;
}

export function listApprovals(
  params: ListApprovalsParams = {},
  signal?: AbortSignal,
): Promise<ApprovalsInboxResponseDto> {
  return adminGet<ApprovalsInboxResponseDto>(
    '/admin/approvals',
    {
      // An empty list must not be sent: the server requires at least one type.
      types: params.types === undefined || params.types.length === 0 ? undefined : params.types.join(','),
      status: params.status,
      limit: params.limit,
    },
    signal,
  );
}
