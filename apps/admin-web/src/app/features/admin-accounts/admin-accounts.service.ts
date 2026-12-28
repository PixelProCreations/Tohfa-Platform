/**
 * Admin Accounts HTTP calls, wired exactly as the Super Admin mobile clients (origin/Dev:
 * apps/mobile/src/roles/admin/api/adminAccounts.ts, subAdmins.ts, promotions.ts, auditLog.ts,
 * roles.ts, zones.ts, warehouseList.ts and profile GET /auth/me). Paths, bodies and queries come
 * from the pure builders in admin-accounts.api.ts, which are unit-tested; this file only sends them.
 *
 * Auth headers and problem+json -> `{ problem, status }` errors come from auth.interceptor. No call
 * moves money, so none sends an Idempotency-Key.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, map, reduce, type Observable } from 'rxjs';
import {
  ADMIN_ACCOUNTS_PATH,
  ADMIN_ZONES_PATH,
  AUDIT_LOG_PATH,
  AUTH_ME_PATH,
  PROMOTIONS_PATH,
  ROLES_PATH,
  SUB_ADMINS_PATH,
  SUB_ADMIN_LIST_MAX_PAGE_SIZE,
  WAREHOUSES_PATH,
  adminAccountPath,
  auditLogQuery,
  createAdminAccountPayload,
  createSubAdminPayload,
  disableAccountPath,
  disableAccountPayload,
  listAdminAccountsQuery,
  promotionDecisionPath,
  promotionDecisionPayload,
  promotionsQuery,
  rolePath,
  subAdminsNextPage,
  subAdminsQuery,
  zonesPath,
  zonesPayload,
  type AdminAccountCreatedDto,
  type AdminAccountDetailDto,
  type AdminAccountListPage,
  type AdminAccountStatusDto,
  type AdminZoneOptionDto,
  type CreateAdminAccountBody,
  type CreateSubAdminBody,
  type CreatedSubAdminDto,
  type CurrentUserDto,
  type DisableAdminAccountBody,
  type FarmerAdminZonesDto,
  type ListAdminAccountsParams,
  type ListAuditLogParams,
  type ListAuditLogResponseDto,
  type ListPromotionsParams,
  type ListSubAdminsParams,
  type PromotionDecisionBody,
  type PromotionPage,
  type PromotionRequestDto,
  type RoleDefinitionDto,
  type RoleListDto,
  type SubAdminDto,
  type WarehousePage,
  type WarehouseRowDto,
} from './admin-accounts.api';

function params(values: Record<string, string>): HttpParams {
  return new HttpParams({ fromObject: values });
}

@Injectable({ providedIn: 'root' })
export class AdminAccountsService {
  private readonly http = inject(HttpClient);

  /** Admin directory, cursor paged (admin.staff.list_view or role.definition.view). */
  listAdminAccounts(p: ListAdminAccountsParams = {}): Observable<AdminAccountListPage> {
    return this.http.get<AdminAccountListPage>(ADMIN_ACCOUNTS_PATH, { params: params(listAdminAccountsQuery(p)) });
  }

  /** One admin account (404 for an unknown or non-admin id). */
  getAdminAccount(id: string): Observable<AdminAccountDetailDto> {
    return this.http.get<AdminAccountDetailDto>(adminAccountPath(id));
  }

  /** POST /admin/accounts (SA, TA, FA, MW; each by its own admin.<role>.create). */
  createAdminAccount(body: CreateAdminAccountBody): Observable<AdminAccountCreatedDto> {
    return this.http.post<AdminAccountCreatedDto>(ADMIN_ACCOUNTS_PATH, createAdminAccountPayload(body));
  }

  /** POST /admin/sub-warehouse-admins (admin.sub_wh_admin.create, BR-81). */
  createSubAdmin(body: CreateSubAdminBody): Observable<CreatedSubAdminDto> {
    return this.http.post<CreatedSubAdminDto>(SUB_ADMINS_PATH, createSubAdminPayload(body));
  }

  listSubAdmins(p: ListSubAdminsParams = {}): Observable<{ items: SubAdminDto[]; page: number; pageSize: number; total: number }> {
    return this.http.get<{ items: SubAdminDto[]; page: number; pageSize: number; total: number }>(SUB_ADMINS_PATH, {
      params: params(subAdminsQuery(p)),
    });
  }

  /** Every live assignment in scope, following `total` page by page (mobile listAllSubAdmins). */
  listAllSubAdmins(warehouseId?: string): Observable<SubAdminDto[]> {
    const fetch = (page: number) =>
      this.listSubAdmins({ warehouseId, page, pageSize: SUB_ADMIN_LIST_MAX_PAGE_SIZE }).pipe(map((res) => ({ res, page })));
    let collected = 0;
    return fetch(1).pipe(
      expand(({ res, page }) => {
        collected += res.items.length;
        const next = subAdminsNextPage({ page, itemsLength: res.items.length, collected, total: res.total });
        return next === null ? EMPTY : fetch(next);
      }),
      reduce((acc: SubAdminDto[], { res }) => acc.concat(res.items), []),
    );
  }

  /** BR-110: disables the account and revokes its sessions. Already DISABLED is a 200 no-op. */
  disableAdminAccount(id: string, body: DisableAdminAccountBody = {}): Observable<AdminAccountStatusDto> {
    return this.http.post<AdminAccountStatusDto>(disableAccountPath(id), disableAccountPayload(body));
  }

  /** BR-113: REPLACES a Farmer Admin's zone set. Throws (no request) for an empty or duplicate list. */
  updateAdminZones(id: string, zoneIds: readonly string[]): Observable<FarmerAdminZonesDto> {
    return this.http.put<FarmerAdminZonesDto>(zonesPath(id), zonesPayload(zoneIds));
  }

  listPromotionRequests(p: ListPromotionsParams = {}): Observable<PromotionPage> {
    return this.http.get<PromotionPage>(PROMOTIONS_PATH, { params: params(promotionsQuery(p)) });
  }

  approvePromotionRequest(id: string, body: PromotionDecisionBody = {}): Observable<PromotionRequestDto> {
    return this.http.post<PromotionRequestDto>(promotionDecisionPath(id, 'approve'), promotionDecisionPayload(body));
  }

  rejectPromotionRequest(id: string, body: PromotionDecisionBody = {}): Observable<PromotionRequestDto> {
    return this.http.post<PromotionRequestDto>(promotionDecisionPath(id, 'reject'), promotionDecisionPayload(body));
  }

  listAuditLog(p: ListAuditLogParams = {}): Observable<ListAuditLogResponseDto> {
    return this.http.get<ListAuditLogResponseDto>(AUDIT_LOG_PATH, { params: params(auditLogQuery(p)) });
  }

  listRoles(): Observable<RoleListDto> {
    return this.http.get<RoleListDto>(ROLES_PATH);
  }

  getRole(code: string): Observable<RoleDefinitionDto> {
    return this.http.get<RoleDefinitionDto>(rolePath(code));
  }

  /** GET /auth/me: the signed-in admin's id and role codes (BR-110 decision). */
  me(): Observable<CurrentUserDto> {
    return this.http.get<CurrentUserDto>(AUTH_ME_PATH);
  }

  /** GET /admin/zones?status=ALL (zone.view), as mobile useAdminZones. A plain array. */
  listZones(): Observable<AdminZoneOptionDto[]> {
    return this.http.get<AdminZoneOptionDto[]>(ADMIN_ZONES_PATH, { params: params({ status: 'ALL' }) });
  }

  /** Every active warehouse (warehouse.all.view), page by page, as mobile listAllWarehouses({ isActive: true }). */
  listActiveWarehouses(): Observable<WarehouseRowDto[]> {
    const fetch = (page: number) =>
      this.http.get<WarehousePage>(WAREHOUSES_PATH, {
        params: params({ isActive: 'true', page: String(page), pageSize: String(SUB_ADMIN_LIST_MAX_PAGE_SIZE) }),
      });
    let collected = 0;
    return fetch(1).pipe(
      expand((res) => {
        collected += res.items.length;
        const next = subAdminsNextPage({ page: res.page, itemsLength: res.items.length, collected, total: res.total });
        return next === null ? EMPTY : fetch(next);
      }),
      reduce((acc: WarehouseRowDto[], res) => acc.concat(res.items), []),
    );
  }
}
