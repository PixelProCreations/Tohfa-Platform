/**
 * The requests of the Reports views (docs/openapi.yaml), as the Super Admin mobile module makes them (origin/Dev:
 * api/reports.ts, alerts.ts, dashboardFeeds.ts). Scope is the server's. Dismissing an alert moves no money and replays
 * harmlessly, so it carries no Idempotency-Key. Announcements go through CommunityService, farmers through ZonesService.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, forkJoin, map, reduce, type Observable } from 'rxjs';
import type { OffsetPage } from '../approvals/approvals.logic';
import { PAGE_LIMIT, financeQuery } from '../finance/finance-api.logic';
import type { CursorPage } from '../finance/finance.types';
import { alertDismissPath, reportRequest, type ReportFilters, type ReportPart } from './reports-api.logic';
import type { PendingTransfers } from './reports-warehouse.logic';
import type { AlertDto, ReportDtos, WarehouseCapacityDto, WarehouseDto } from './reports.types';

/** One page of alerts, as on mobile. */
const ALERT_PAGE = 50;

@Injectable({ providedIn: 'root' })
export class ReportsService {
  private readonly http = inject(HttpClient);

  /** Each report has its own permission (reports-views.logic.ts PERM). */
  report<P extends ReportPart>(part: P, filters: ReportFilters): Observable<ReportDtos[P]> {
    const { path, query } = reportRequest(part, filters);
    return this.http.get<ReportDtos[P]>(path, { params: query });
  }

  /** warehouse.all.view, every page. */
  warehouses(): Observable<WarehouseDto[]> {
    let page = 1;
    let seen = 0;
    const fetch = (): Observable<OffsetPage<WarehouseDto>> => this.http.get<OffsetPage<WarehouseDto>>('/v1/warehouses', { params: financeQuery({ page, pageSize: PAGE_LIMIT }) });
    return fetch().pipe(
      expand((res) => {
        seen += res.items.length;
        page += 1;
        return res.items.length === 0 || seen >= res.total ? EMPTY : fetch();
      }),
      reduce<OffsetPage<WarehouseDto>, WarehouseDto[]>((all, res) => [...all, ...res.items], []),
    );
  }

  /** warehouse.own.view */
  capacity(warehouseId: string): Observable<WarehouseCapacityDto> {
    return this.http.get<WarehouseCapacityDto>(`/v1/warehouses/${encodeURIComponent(warehouseId)}/capacity`);
  }

  /** transfer.inter_warehouse.view. The exact totals: a one-row page per status reports the full match count. */
  pendingTransfers(warehouseId: string): Observable<PendingTransfers> {
    const count = (status: string): Observable<number> =>
      this.http.get<OffsetPage<unknown>>('/v1/warehouse-transfers', { params: financeQuery({ status, warehouseId, page: 1, pageSize: 1 }) }).pipe(map((res) => res.total));
    return forkJoin({ pendingApproval: count('PENDING_APPROVAL'), inTransit: count('IN_TRANSIT') });
  }

  /** alert.own.view */
  alerts(cursor?: string): Observable<CursorPage<AlertDto>> {
    return this.http.get<CursorPage<AlertDto>>('/v1/admin/alerts', { params: financeQuery({ limit: ALERT_PAGE, cursor }) });
  }

  /** alert.own.view: hides the alert from the caller's own list until its condition clears (BR-78). */
  dismissAlert(itemKey: string): Observable<unknown> {
    return this.http.post(alertDismissPath(itemKey), null);
  }
}
