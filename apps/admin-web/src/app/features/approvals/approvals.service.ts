/**
 * Approvals Inbox reads (SA-M2-S04), wired exactly as the Super Admin mobile screen does
 * (Dev: apps/mobile/src/roles/admin/screens/dashboard/ApprovalsInboxScreen.tsx and the api/
 * wrappers it imports). Every path, query and limit below is declared in docs/openapi.yaml:
 *
 *   GET /warehouse-transfers         status=PENDING_APPROVAL&page=1&pageSize=100  transfer.inter_warehouse.view
 *   GET /admin/promotions            status=PENDING&limit=100                     admin.promotion.view
 *   GET /admin/stock-adjustments     status=PENDING&page=1&pageSize=100           inventory.stock_adjustment.create
 *   GET /admin/farmer-applications   status=SUBMITTED&limit=100                   farmer.application.list_pending
 *   GET /admin/listings              status=PENDING_APPROVAL&limit=100            listing.queue.view_pending
 *   GET /warehouses                  page=N&pageSize=100 (follows total)          warehouse.all.view
 *
 * Gating (two codes per kind) and the per-source failure isolation live in approvals.logic.ts so
 * they are unit-tested without Angular. Auth headers and problem+json come from auth.interceptor.
 *
 * Read-only: mobile opens no detail and makes no decision from this list, and neither do we.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { AdminFarmerApplicationsService } from '../farmer-applications/farmer-applications.service';
import {
  PAGE_SIZE,
  TRANSFER_LIST_MAX_PAGE_SIZE,
  WAREHOUSE_LIST_MAX_PAGE_SIZE,
  listAllWarehouses,
  loadInbox,
  type AdminListingDto,
  type CursorPage,
  type InboxResult,
  type OffsetPage,
  type PromotionRequestDto,
  type StockAdjustmentDto,
  type TransferSummaryDto,
  type WarehouseDto,
} from './approvals.logic';

function params(query: Record<string, string | number>): HttpParams {
  let p = new HttpParams();
  for (const [key, value] of Object.entries(query)) p = p.set(key, String(value));
  return p;
}

@Injectable({ providedIn: 'root' })
export class ApprovalsService {
  private readonly http = inject(HttpClient);
  private readonly rbac = inject(RbacService);
  private readonly applications = inject(AdminFarmerApplicationsService);

  /** Every permitted kind, merged in mobile's order; never errors (failures set `hasError`). */
  loadInbox(): Observable<InboxResult> {
    return loadInbox((code) => this.rbac.can(code), {
      transfers: () => this.listPendingTransfers(),
      promotions: () => this.listPendingPromotions(),
      adjustments: () => this.listPendingAdjustments(),
      applications: () => this.applications.list({ status: 'SUBMITTED', limit: PAGE_SIZE }),
      listings: () => this.listPendingListings(),
      warehouses: () => listAllWarehouses((page) => this.listWarehouses(page)),
    });
  }

  listPendingTransfers(): Observable<OffsetPage<TransferSummaryDto>> {
    return this.http.get<OffsetPage<TransferSummaryDto>>('/v1/warehouse-transfers', {
      params: params({ status: 'PENDING_APPROVAL', page: 1, pageSize: TRANSFER_LIST_MAX_PAGE_SIZE }),
    });
  }

  listPendingPromotions(): Observable<CursorPage<PromotionRequestDto>> {
    return this.http.get<CursorPage<PromotionRequestDto>>('/v1/admin/promotions', {
      params: params({ status: 'PENDING', limit: PAGE_SIZE }),
    });
  }

  listPendingAdjustments(): Observable<OffsetPage<StockAdjustmentDto>> {
    return this.http.get<OffsetPage<StockAdjustmentDto>>('/v1/admin/stock-adjustments', {
      params: params({ status: 'PENDING', page: 1, pageSize: PAGE_SIZE }),
    });
  }

  listPendingListings(): Observable<CursorPage<AdminListingDto>> {
    return this.http.get<CursorPage<AdminListingDto>>('/v1/admin/listings', {
      params: params({ status: 'PENDING_APPROVAL', limit: PAGE_SIZE }),
    });
  }

  listWarehouses(page: number): Observable<OffsetPage<WarehouseDto>> {
    return this.http.get<OffsetPage<WarehouseDto>>('/v1/warehouses', {
      params: params({ page, pageSize: WAREHOUSE_LIST_MAX_PAGE_SIZE }),
    });
  }
}
