/**
 * The HTTP calls of Roles and Assign & Access, wired as the Super Admin mobile client
 * (origin/Dev apps/mobile/src/roles/admin/api/roles.ts; useStaffData.ts useAdminAccountsDirectory).
 * Paths and bodies come from the pure builders in workforce-roles.api.ts; this file only sends
 * them. The admin directory is read through the Admin Accounts module's service (same endpoint,
 * GET /admin/accounts, readable with role.definition.view).
 *
 * Auth headers and problem+json -> ApiError come from auth.interceptor. No call moves money, so
 * none sends an Idempotency-Key.
 */
import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, expand, map, scan, type Observable } from 'rxjs';
import { AdminAccountsService } from '../admin-accounts/admin-accounts.service';
import {
  adminAutoFetchAllowed,
  directoryNextCursor,
  directoryPageParams,
  getRoleRequest,
  listRolesRequest,
  resetRoleOverridesRequest,
  updateRolePermissionsRequest,
  type AdminAccountListItemDto,
  type ApiRequest,
  type RoleDefinitionDto,
  type RoleListDto,
  type UpdateRolePermissionsBody,
} from './workforce-roles.api';

/** The directory loaded so far, and whether more pages are still coming. */
export interface AdminDirectoryState {
  items: AdminAccountListItemDto[];
  loading: boolean;
}

@Injectable({ providedIn: 'root' })
export class WorkforceRolesService {
  private readonly http = inject(HttpClient);
  private readonly adminAccounts = inject(AdminAccountsService);

  private send<T>(r: ApiRequest): Observable<T> {
    return this.http.request<T>(r.method, r.url, {
      body: r.body,
      params: new HttpParams({ fromObject: { ...(r.params ?? {}) } }),
    });
  }

  listRoles(): Observable<RoleListDto> {
    return this.send<RoleListDto>(listRolesRequest());
  }

  getRole(code: string): Observable<RoleDefinitionDto> {
    return this.send<RoleDefinitionDto>(getRoleRequest(code));
  }

  /** BR-300 (role.permission.edit): answers with the role as stored. */
  updateRolePermissions(code: string, body: UpdateRolePermissionsBody): Observable<RoleDefinitionDto> {
    return this.send<RoleDefinitionDto>(updateRolePermissionsRequest(code, body));
  }

  /** BR-300 (role.permission.edit): every override back to its default; answers with the role. */
  resetRoleOverrides(code: string): Observable<RoleDefinitionDto> {
    return this.send<RoleDefinitionDto>(resetRoleOverridesRequest(code));
  }

  /**
   * The admin directory for the user select, as mobile useAdminAccountsDirectory: pages of 100,
   * fetched one after another without a click up to the mobile cap. Emits the rows loaded so far
   * after each page, so the select opens as soon as the first page is in.
   */
  adminDirectory(): Observable<AdminDirectoryState> {
    type Step = { items: AdminAccountListItemDto[]; next: string | null; loaded: number };
    const page = (cursor: string | null, loaded: number): Observable<Step> =>
      this.adminAccounts.listAdminAccounts(directoryPageParams(cursor)).pipe(
        map((p) => ({ items: p.items, next: directoryNextCursor(p), loaded: loaded + p.items.length })),
      );
    return page(null, 0).pipe(
      expand((step) =>
        step.next !== null && adminAutoFetchAllowed({ loaded: step.loaded, hasMore: true }) ? page(step.next, step.loaded) : EMPTY,
      ),
      scan(
        (acc: AdminDirectoryState, step: Step) => ({
          items: [...acc.items, ...step.items],
          loading: step.next !== null && adminAutoFetchAllowed({ loaded: step.loaded, hasMore: true }),
        }),
        { items: [], loading: true },
      ),
    );
  }
}
