/**
 * Live data for the staff & attendance screens. Thin TanStack Query wrappers
 * over roles/admin/api/staff.ts and api/attendance.ts; every decision (scope
 * filter, mapping, dates, request bodies) lives in ./mappers.ts, which is tested.
 *
 * Keys are adminKeys.scoped(module, warehouseId, ...), so one warehouse's rows
 * never answer another warehouse's query (BR-30). Each hook takes `enabled`,
 * so a caller without the permission never sends the request (Sub would 403).
 * A staff write invalidates staff and attendance (the roll call lists active
 * staff); an attendance write invalidates attendance.
 */
import { useCallback, useEffect, useMemo } from 'react';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import {
  getAttendanceHistory,
  getAttendanceSummary,
  getRollCall,
  listAttendance,
  markAttendance,
  markAttendanceBulk,
  type AttendanceListDto,
  type AttendanceRowDto,
  type BulkAttendanceBody,
  type MarkAttendanceBody,
} from '../../../api/attendance';
import { useAdminMutation, useAdminQuery, useCursorList } from '../../../api/hooks';
import { ADMIN_ACCOUNTS_MODULE, adminAccountKeys, adminKeys } from '../../../api/queryKeys';
import {
  createStaff,
  deactivateStaff,
  getStaff,
  listStaff,
  updateStaff,
  type CreateStaffBody,
  type StaffReadDto,
  type StaffStatus,
  type UpdateStaffBody,
} from '../../../api/staff';
import {
  createAdminAccount,
  listAdminAccounts,
  type AdminAccountListItemDto,
  type AdminAccountListPage,
} from '../../../api/adminAccounts';
import {
  listRoles,
  resetRoleOverrides,
  updateRolePermissions,
  type RoleDefinitionDto,
  type RoleListDto,
  type UpdateRolePermissionsBody,
} from '../../../api/roles';
import { createSubAdmin } from '../../../api/subAdmins';
import { useWarehouseOptions } from '../shared/useWarehouseOptions';
import { withRole } from './accessGrantEditor';
import type { AccountRequest } from './accessMappers';
import {
  makeWarehouseNameOf,
  STAFF_CODES,
  toAttendanceChanges,
  toHistoryEntry,
  toRollCallRows,
  toStaffMember,
  toSummaryRows,
  type WarehouseNameOf,
} from './mappers';
import { ADMIN_DIRECTORY_PAGE_LIMIT, adminAutoFetchAllowed } from './staffAccountsMerge';
import type { PermissionCheck, WarehouseScope } from './types';

export const STAFF_MODULE = 'warehouseStaff';
export const ATTENDANCE_MODULE = 'staffAttendance';
const PAGE_LIMIT = 20;

const STAFF_WRITE_INVALIDATES: readonly QueryKey[] = [adminKeys.module(STAFF_MODULE), adminKeys.module(ATTENDANCE_MODULE)];
const ATTENDANCE_WRITE_INVALIDATES: readonly QueryKey[] = [adminKeys.module(ATTENDANCE_MODULE)];
/** Create account can add an admin login, which the merged Staff list shows from the admin directory. */
const ACCOUNT_CREATE_INVALIDATES: readonly QueryKey[] = [...STAFF_WRITE_INVALIDATES, adminKeys.module(ADMIN_ACCOUNTS_MODULE)];

/** Warehouse options and names. Only a holder of warehouse.all.view asks GET /warehouses. */
export function useStaffWarehouses(scope: WarehouseScope, can: PermissionCheck) {
  const list = useWarehouseOptions({ enabled: can(STAFF_CODES.warehouseList) });
  const nameOf = useMemo<WarehouseNameOf>(() => makeWarehouseNameOf(scope, list.options), [scope, list.options]);
  return { ...list, nameOf };
}

export function useStaffList(
  scope: WarehouseScope,
  filters: { warehouseId: string | undefined; status: StaffStatus | undefined; q: string },
  nameOf: WarehouseNameOf,
  enabled: boolean,
) {
  const map = useCallback((dto: StaffReadDto) => toStaffMember(dto, nameOf), [nameOf]);
  return useCursorList(
    adminKeys.scoped(STAFF_MODULE, scope.warehouseId, { resource: 'list', ...filters }),
    (cursor, signal) => listStaff({ ...filters, cursor, limit: PAGE_LIMIT }, signal),
    map,
    { enabled },
  );
}

const identityAdmin = (dto: AdminAccountListItemDto) => dto;

/**
 * The admin directory (GET /admin/accounts) for the merged Staff list: unfiltered,
 * walked to the end automatically up to the cap in staffAccountsMerge.ts, after
 * which `hasMore` stays true and the screen offers "Load more admin accounts".
 * Keyed under adminAccountKeys.list(), so a disable / zone edit / create in the
 * Admin Accounts module (which invalidates that module) refreshes it too.
 */
export function useAdminAccountsDirectory(enabled: boolean) {
  const list = useCursorList<AdminAccountListItemDto, AdminAccountListItemDto, AdminAccountListPage>(
    [...adminAccountKeys.list(), { role: null, q: '', limit: ADMIN_DIRECTORY_PAGE_LIMIT }],
    (cursor, signal) => listAdminAccounts({ cursor, limit: ADMIN_DIRECTORY_PAGE_LIMIT }, signal),
    identityAdmin,
    { enabled },
  );
  const { loadMore, hasMore } = list;
  const loaded = list.items.length;
  useEffect(() => {
    if (enabled && adminAutoFetchAllowed({ loaded, hasMore })) loadMore();
    // loadMore is a new closure each render; the page count and hasMore drive this.
  }, [enabled, loaded, hasMore]);
  return list;
}

export function useStaffDetail(scope: WarehouseScope, staffId: string | undefined, nameOf: WarehouseNameOf, enabled: boolean) {
  const on = enabled && staffId !== undefined;
  const query = useAdminQuery(
    adminKeys.scoped(STAFF_MODULE, scope.warehouseId, { resource: 'detail', id: staffId ?? '' }),
    (signal) => getStaff(staffId ?? '', signal),
    { enabled: on },
  );
  const member = useMemo(() => (query.data === undefined ? undefined : toStaffMember(query.data, nameOf)), [query.data, nameOf]);
  return {
    member,
    /** The detail read itself: carries the BR-295 details the list rows do not (none in a limited read, BR-84r). */
    detailDto: query.data,
    isLoading: on && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

export function useRollCall(
  scope: WarehouseScope,
  date: string,
  warehouseId: string | undefined,
  nameOf: WarehouseNameOf,
  now: Date,
  enabled: boolean,
) {
  const query = useAdminQuery(
    adminKeys.scoped(ATTENDANCE_MODULE, scope.warehouseId, { resource: 'roll-call', date, warehouseId }),
    (signal) => getRollCall({ date, warehouseId }, signal),
    { enabled },
  );
  const rows = useMemo(() => (query.data === undefined ? [] : toRollCallRows(query.data, nameOf, now)), [query.data, nameOf, now]);
  return {
    rows,
    summary: query.data?.summary,
    isLoading: enabled && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

export function useAttendanceSummary(
  scope: WarehouseScope,
  params: { staffId?: string | undefined; warehouseId?: string | undefined; month?: string | undefined; from?: string | undefined; to?: string | undefined },
  enabled: boolean,
) {
  const query = useAdminQuery(
    adminKeys.scoped(ATTENDANCE_MODULE, scope.warehouseId, { resource: 'summary', ...params }),
    (signal) => getAttendanceSummary(params, signal),
    { enabled },
  );
  const rows = useMemo(() => (query.data === undefined ? [] : toSummaryRows(query.data)), [query.data]);
  return {
    totals: query.data?.totals,
    rows,
    isLoading: enabled && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

/** Attendance rows over a range, newest day first; `firstPage.summary` holds the exact counts. */
export function useAttendanceList(
  scope: WarehouseScope,
  params: { staffId?: string | undefined; warehouseId?: string | undefined; from: string; to: string },
  now: Date,
  enabled: boolean,
) {
  const map = useCallback((dto: AttendanceRowDto) => toHistoryEntry(dto, now), [now]);
  return useCursorList<AttendanceRowDto, ReturnType<typeof toHistoryEntry>, AttendanceListDto>(
    adminKeys.scoped(ATTENDANCE_MODULE, scope.warehouseId, { resource: 'list', ...params }),
    (cursor, signal) => listAttendance({ ...params, cursor, limit: PAGE_LIMIT }, signal),
    map,
    { enabled },
  );
}

/** One staff member's mark on one day (null when not marked). */
export function useAttendanceDay(scope: WarehouseScope, staffId: string, date: string, enabled: boolean) {
  const query = useAdminQuery(
    adminKeys.scoped(ATTENDANCE_MODULE, scope.warehouseId, { resource: 'day', staffId, date }),
    (signal) => listAttendance({ staffId, from: date, to: date, limit: 1 }, signal),
    { enabled },
  );
  return {
    row: query.data === undefined ? undefined : (query.data.items[0] ?? null),
    isLoading: enabled && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

export function useAttendanceChanges(scope: WarehouseScope, staffId: string, date: string, now: Date, enabled: boolean) {
  const query = useAdminQuery(
    adminKeys.scoped(ATTENDANCE_MODULE, scope.warehouseId, { resource: 'history', staffId, date }),
    (signal) => getAttendanceHistory(staffId, date, signal),
    { enabled },
  );
  const changes = useMemo(() => (query.data === undefined ? [] : toAttendanceChanges(query.data, now)), [query.data, now]);
  return { changes, isLoading: enabled && query.isPending, error: query.error };
}

export function useCreateStaffMutation() {
  return useAdminMutation({
    mutationFn: (body: CreateStaffBody) => createStaff(body),
    invalidates: STAFF_WRITE_INVALIDATES,
  });
}

export function useUpdateStaffMutation() {
  return useAdminMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateStaffBody }) => updateStaff(id, body),
    invalidates: STAFF_WRITE_INVALIDATES,
  });
}

export function useDeactivateStaffMutation() {
  return useAdminMutation({
    mutationFn: (id: string) => deactivateStaff(id),
    invalidates: STAFF_WRITE_INVALIDATES,
  });
}

export function useMarkAttendanceMutation() {
  return useAdminMutation({
    mutationFn: ({ staffId, date, body }: { staffId: string; date: string; body: MarkAttendanceBody }) => markAttendance(staffId, date, body),
    invalidates: ATTENDANCE_WRITE_INVALIDATES,
  });
}

// ─── Roles and accounts (Roles, Assign Access, Create account) ───────────────

export const ROLES_MODULE = 'roleDefinitions';

/** GET /roles (role.definition.view). Role definitions are not warehouse rows, so the key is unscoped. */
const ROLES_LIST_KEY = adminKeys.scoped(ROLES_MODULE, undefined, { resource: 'list' });

export function useRoleDefinitions(enabled: boolean) {
  const query = useAdminQuery(ROLES_LIST_KEY, (signal) => listRoles(signal), { enabled });
  return {
    roles: query.data?.items ?? [],
    isLoading: enabled && query.isPending,
    error: query.error,
    refresh: () => {
      void query.refetch();
    },
  };
}

/**
 * BR-300: save a role's grant draft (PUT /roles/{code}/permissions) or reset
 * it to its defaults (DELETE /roles/{code}/permissions/overrides).
 *
 * On success the role the server answers with replaces the cached one at once
 * (withRole), then every role query is refetched BEFORE the mutation settles
 * (onSuccess returns the invalidation). The screen leaves its saving state
 * showing the server's stored grants, never an optimistic copy of the draft,
 * and still does when that refetch fails.
 *
 * On failure the roles are refetched too (not awaited): a 409 ROLE_LOCKED or a
 * 404 means the cached `editable` flag or the role itself is out of date, so
 * the screen falls back to its read-only state from the server's answer.
 */
export function useRoleGrantMutations() {
  const queryClient = useQueryClient();
  const refetchRoles = () => queryClient.invalidateQueries({ queryKey: adminKeys.module(ROLES_MODULE) });
  const applySaved = (role: RoleDefinitionDto) => {
    queryClient.setQueryData<RoleListDto>(ROLES_LIST_KEY, (list) => withRole(list, role));
    return refetchRoles();
  };
  const save = useMutation({
    mutationFn: ({ code, body }: { code: string; body: UpdateRolePermissionsBody }) => updateRolePermissions(code, body),
    onSuccess: applySaved,
    onError: () => void refetchRoles(),
  });
  const reset = useMutation({
    mutationFn: (code: string) => resetRoleOverrides(code),
    onSuccess: applySaved,
    onError: () => void refetchRoles(),
  });
  return { save, reset };
}

/**
 * The account a Create account form sends: a login (POST /admin/accounts, or
 * POST /admin/sub-warehouse-admins for a Sub) or a staff record without one.
 * Resolves to the generated code to show (ADM-nnn / SWA-nnn / STF-nnnn).
 */
export function useCreateAccountMutation() {
  return useAdminMutation({
    mutationFn: async (request: AccountRequest): Promise<string | null> => {
      if (request.kind === 'admin') return (await createAdminAccount(request.body)).adminCode;
      if (request.kind === 'subAdmin') return (await createSubAdmin(request.body)).adminCode;
      return (await createStaff(request.body)).staffCode;
    },
    invalidates: ACCOUNT_CREATE_INVALIDATES,
  });
}

/** Sends each chunk in turn; a failed chunk stops the rest (each chunk is all-or-nothing). */
export function useBulkAttendanceMutation() {
  return useAdminMutation({
    mutationFn: async ({ date, chunks }: { date: string; chunks: readonly BulkAttendanceBody['entries'][] }) => {
      let created = 0;
      for (const entries of chunks) {
        const result = await markAttendanceBulk(date, { entries });
        created += result.created;
      }
      return created;
    },
    invalidates: ATTENDANCE_WRITE_INVALIDATES,
  });
}
