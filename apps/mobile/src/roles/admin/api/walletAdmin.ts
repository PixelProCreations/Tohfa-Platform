/**
 * Admin wallet oversight API (apps/api/src/modules/wallet/wallet.admin.ts):
 *   GET /admin/wallets/transactions   wallet.admin.view   (wallet ledger across customers; cursor-paged)
 *   GET /admin/wallets/flagged        wallet.admin.view   (wallets with risk flags; cursor-paged)
 *   GET /admin/wallets/summary        wallet.admin.view   (liability and top-up totals)
 *
 * All three are read-only, so none needs an Idempotency-Key (root CLAUDE.md 2.4
 * applies to money-moving writes only). Wallet rows come from the append-only
 * ledger (root CLAUDE.md 2.3); balances here are the trigger-maintained cache.
 *
 * DTOs mirror the server's zod response shapes field for field.
 *
 * Money stays as the API's decimal string (`Money`); the screens' mappers turn
 * it into integer paise.
 *
 * No UI imports, so the Main Warehouse admin can reuse this module.
 */
import type { Money } from '@tohfa/shared-types';
import type { PageMeta } from '../../../shell/api/pagination';
import { adminGet } from './http';

/**
 * Ledger entry kinds the admin transactions endpoint returns. Declared here
 * (not imported) because the admin endpoint's set differs from the shared
 * `WalletTxnType` enum in @tohfa/shared-types.
 */
export type AdminWalletTxnType =
  | 'TOPUP_CASH'
  | 'TOPUP_DIGITAL'
  | 'ORDER_DEBIT'
  | 'PAYOUT_DEBIT'
  | 'SUBSCRIPTION_DEBIT'
  | 'TRANSFER_OUT'
  | 'ORDER_REFUND';

/**
 * `type` filter accepted by GET /admin/wallets/transactions: the concrete ledger
 * kinds plus the three legacy category aliases the server maps onto them.
 */
export type AdminWalletTxnTypeFilter = AdminWalletTxnType | 'top-up' | 'deduction' | 'refund';

export type AdminWalletStatus = 'ACTIVE' | 'FROZEN' | 'CLOSED';

/** One ledger row in the admin transaction list. */
export interface AdminWalletTransactionItemDto {
  id: string;
  walletId: string;
  customerId: string | null;
  customerName: string | null;
  txnType: AdminWalletTxnType;
  txnCode: string;
  amount: Money | string;
  balanceAfter: Money | string;
  refType: string | null;
  refId: string | null;
  fiscalCashTag: string | null;
  warehouseId: string | null;
  performedBy: string | null;
  performedAt: string;
  remarks: string | null;
  /** Ledger rows are immutable, so every listed row is COMPLETED. */
  status: 'COMPLETED';
}

export interface ListAdminWalletTransactionsResponseDto {
  items: AdminWalletTransactionItemDto[];
  page: PageMeta;
}

export interface ListAdminWalletTransactionsParams {
  customerId?: string | undefined;
  type?: AdminWalletTxnTypeFilter | undefined;
  /** ISO datetime or YYYY-MM-DD. */
  from?: string | undefined;
  /** ISO datetime or YYYY-MM-DD. */
  to?: string | undefined;
  cursor?: string | undefined;
  /** 1-100; the server defaults to 20. */
  limit?: number | undefined;
}

/** One wallet the server has flagged for review. */
export interface FlaggedWalletItemDto {
  walletId: string;
  ownerType: 'CUSTOMER' | 'FARMER';
  customerId: string | null;
  farmerId: string | null;
  ownerName: string | null;
  balance: Money | string;
  status: AdminWalletStatus;
  flags: string[];
  recentTxnCount: number;
}

export interface ListFlaggedWalletsResponseDto {
  items: FlaggedWalletItemDto[];
  page: PageMeta;
}

export interface ListFlaggedWalletsParams {
  /** A wallet id (uuid): this endpoint pages by wallet id, not an opaque cursor. */
  cursor?: string | undefined;
  /** 1-100; the server defaults to 20. */
  limit?: number | undefined;
}

export interface WalletSummaryDto {
  totalLiability: Money | string;
  activeWallets: number;
  totalTopups: Money | string;
  topupCount: number;
}

export interface GetWalletSummaryParams {
  /** YYYY-MM-DD. */
  from?: string | undefined;
  /** YYYY-MM-DD. */
  to?: string | undefined;
}

export function listAdminWalletTransactions(
  params: ListAdminWalletTransactionsParams = {},
  signal?: AbortSignal,
): Promise<ListAdminWalletTransactionsResponseDto> {
  return adminGet<ListAdminWalletTransactionsResponseDto>(
    '/admin/wallets/transactions',
    {
      customerId: params.customerId,
      type: params.type,
      from: params.from,
      to: params.to,
      cursor: params.cursor,
      limit: params.limit,
    },
    signal,
  );
}

export function listFlaggedWallets(
  params: ListFlaggedWalletsParams = {},
  signal?: AbortSignal,
): Promise<ListFlaggedWalletsResponseDto> {
  return adminGet<ListFlaggedWalletsResponseDto>(
    '/admin/wallets/flagged',
    { cursor: params.cursor, limit: params.limit },
    signal,
  );
}

export function getWalletSummary(params: GetWalletSummaryParams = {}, signal?: AbortSignal): Promise<WalletSummaryDto> {
  return adminGet<WalletSummaryDto>('/admin/wallets/summary', { from: params.from, to: params.to }, signal);
}
