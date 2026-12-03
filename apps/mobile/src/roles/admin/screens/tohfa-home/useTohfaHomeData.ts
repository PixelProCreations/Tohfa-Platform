/**
 * RBAC-gated live data loader for TohfaHomeScreen.
 *
 * Uses plain React state + AbortController instead of TanStack Query so the
 * Home tab stays self-contained in any shell/test harness without requiring a
 * QueryClientProvider. Each endpoint runs only when `can` grants its RBAC code
 * and degrades to `undefined` (keeping `'—'` / empty cards) on failure or
 * partial pagination.
 */
import { useCallback, useEffect, useState } from 'react';
import { listApprovals } from '../../api/approvals';
import { listAuditLog } from '../../api/auditLog';
import { getFarmerSummary } from '../../api/farmers';
import { getFinanceRevenueReport } from '../../api/finance';
import { listAdminListings } from '../../api/listings';
import { listNotifications } from '../../api/notifications';
import { listPayouts, PAYOUT_AWAITING_STATUS } from '../../api/payouts';
import { getSalesSummary } from '../../api/sales';
import { getTaskSummary } from '../../api/tasks';
import { listAudits } from '../../api/audits';
import { listWarehouses } from '../../api/warehouses';
import { listWarehouseTransfers } from '../../api/warehouseTransfers';
import type { Can } from '../../permissions/can';
import {
  countTransferDiscrepancies,
  EMPTY_TOHFA_HOME_DATA,
  tohfaDateWindow,
  type TohfaDateRange,
  type TohfaHomeLiveData,
} from './tohfaHomeLogic';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export interface UseTohfaHomeDataResult {
  data: TohfaHomeLiveData;
  refresh: () => void;
}

export function useTohfaHomeData(
  can: Can | undefined,
  dateRange: TohfaDateRange,
  now: Date,
): UseTohfaHomeDataResult {
  const [data, setData] = useState<TohfaHomeLiveData>(EMPTY_TOHFA_HOME_DATA);
  const [refreshTick, setRefreshTick] = useState(0);
  const { from, to } = tohfaDateWindow(dateRange, now);

  const refresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!can) {
      setData(EMPTY_TOHFA_HOME_DATA);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    const allow = (code: string) => can(code);

    void (async () => {
      const [
        notifRes,
        farmerRes,
        taskRes,
        listingRes,
        auditRes,
        warehousesRes,
        transfersRes,
        salesRes,
        financeRevRes,
        payoutsRes,
        approvalsRes,
        auditLogRes,
      ] = await Promise.all([
        allow('notification.own.view') ? safe(() => listNotifications({ limit: 1, unreadOnly: true }, signal)) : undefined,
        allow('farmer.profile.view_all') ? safe(() => getFarmerSummary(signal)) : undefined,
        allow('task.own.view') ? safe(() => getTaskSummary({}, signal)) : undefined,
        allow('listing.queue.view_pending')
          ? safe(() => listAdminListings({ status: 'PENDING_APPROVAL', limit: 100 }, signal))
          : undefined,
        allow('audit.view')
          ? safe(() => listAudits({ status: ['IN_PROGRESS', 'SCHEDULED'], limit: 100 }, signal))
          : undefined,
        allow('warehouse.all.view') ? safe(() => listWarehouses({ isActive: true, pageSize: 20 }, signal)) : undefined,
        allow('transfer.inter_warehouse.view') ? safe(() => listWarehouseTransfers({ pageSize: 50 }, signal)) : undefined,
        allow('sales.dashboard.view') ? safe(() => getSalesSummary({ from, to }, signal)) : undefined,
        allow('finance.sales_income.view') ? safe(() => getFinanceRevenueReport({ from, to }, signal)) : undefined,
        allow('payout.view') ? safe(() => listPayouts({ status: PAYOUT_AWAITING_STATUS, limit: 100 }, signal)) : undefined,
        allow('admin.approvals.view') ? safe(() => listApprovals({ status: 'pending', limit: 3 }, signal)) : undefined,
        allow('auditlog.view') ? safe(() => listAuditLog({ limit: 3 }, signal)) : undefined,
      ]);

      if (signal.aborted) return;

      const settledAny = [
        notifRes,
        farmerRes,
        taskRes,
        listingRes,
        auditRes,
        warehousesRes,
        transfersRes,
        salesRes,
        financeRevRes,
        payoutsRes,
        approvalsRes,
        auditLogRes,
      ].some((v) => v !== undefined);

      setData({
        unreadCount: notifRes?.unreadCount,
        farmerSummary: farmerRes,
        openTaskCount: taskRes?.open,
        pendingListingsCount: listingRes && !listingRes.page.hasMore ? listingRes.items.length : undefined,
        activeAuditsCount: auditRes && !auditRes.page.hasMore ? auditRes.items.length : undefined,
        warehouses: warehousesRes?.items,
        warehousesTotal: warehousesRes?.total,
        transferDiscrepancyCount:
          transfersRes && transfersRes.items.length === transfersRes.total
            ? countTransferDiscrepancies(transfersRes.items)
            : undefined,
        salesSummary: salesRes,
        financeRevenue: financeRevRes,
        payoutsAwaitingApprovalCount: payoutsRes && !payoutsRes.hasMore ? payoutsRes.items.length : undefined,
        approvals: approvalsRes?.items,
        auditLogs: auditLogRes?.items,
        lastUpdatedAt: settledAny ? new Date() : undefined,
      });
    })();

    return () => controller.abort();
  }, [can, from, to, refreshTick]);

  return { data, refresh };
}
