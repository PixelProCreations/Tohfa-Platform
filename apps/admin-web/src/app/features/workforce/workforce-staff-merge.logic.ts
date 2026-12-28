/**
 * The Staff list as ONE list: warehouse floor staff (GET /v1/admin/warehouse-staff) and admin
 * accounts (GET /v1/admin/accounts), each row tagged with its type and status. Ported verbatim from
 * the Super Admin mobile staffAccountsMerge.ts (origin/Dev
 * apps/mobile/src/roles/admin/screens/warehouse/staff-attendance/). Used by the hub's roster preview
 * and the Staff Directory.
 *
 * Which source is requested is decided only from docs/rbac.json codes:
 *   floor staff     admin.staff.list_view
 *   admin accounts  admin.staff.manage AND (admin.staff.list_view | role.definition.view)
 * A source the caller may not request is never sent, and the view says so in a notice.
 *
 * Merge and pagination (as mobile):
 *   - floor staff stay server-filtered and cursor paged (status, warehouse, `q`); "Load more floor
 *     staff" loads the next page;
 *   - the admin directory is fetched unfiltered and walked automatically up to
 *     ADMIN_DIRECTORY_MAX_PAGES pages (a transport cap); past it a "Load more admin accounts" button
 *     stays. Search, status and type filters apply to admin rows on the client;
 *   - rows of both sources are sorted together by name (then floor staff first, then id);
 *   - an admin account has no warehouse binding, so a picked warehouse drops admin rows;
 *   - an admin row never carries a mobile (the API sends none).
 *
 * No Angular import: test/workforce-staff.logic.test.ts runs it in plain Node.
 */
import type { AdminAccountListItemDto, AdminAccountStatus } from '../admin-accounts/admin-accounts.api';
import { canOpenAdminDirectory, type CreateRoleKey } from '../admin-accounts/admin-accounts.logic';
import type { StaffMember, Tone } from './workforce-staff.logic';
import type { StaffStringKey } from './workforce-staff.strings';
import { STAFF_CODES, type PermissionCheck } from './workforce.logic';

/** Transport page size for GET /admin/accounts (the server maximum is 100). */
export const ADMIN_DIRECTORY_PAGE_LIMIT = 100;
/** How many directory pages are fetched without a click (a transport cap, not a business rule). */
export const ADMIN_DIRECTORY_MAX_PAGES = 5;

/** The list-item fields the merge reads (a zone needs only its name here). */
export type AdminDirectoryItem = Pick<AdminAccountListItemDto, 'id' | 'fullName' | 'roleCode' | 'roles' | 'status'> & {
  zones: readonly { id: string; name: string }[];
};

export type StaffAccountStatusFilter = 'All' | 'ACTIVE' | 'INACTIVE';
/** 'FLOOR_STAFF' or one admin role badge (the highest role the server reports). No Driver. */
export type StaffAccountTypeFilter = 'ALL' | 'FLOOR_STAFF' | CreateRoleKey;

const ADMIN_ROLE_TYPES: readonly CreateRoleKey[] = ['SA', 'TA', 'FA', 'MW', 'SW'];
export const STAFF_ACCOUNT_TYPE_FILTERS: readonly StaffAccountTypeFilter[] = ['ALL', 'FLOOR_STAFF', ...ADMIN_ROLE_TYPES];
export const STAFF_ACCOUNT_STATUS_FILTERS: readonly StaffAccountStatusFilter[] = ['All', 'ACTIVE', 'INACTIVE'];

/** docs/openapi.yaml admin role code -> badge key (display lookup of a server value, never a grant). */
const ROLE_TYPE_BY_CODE: Readonly<Record<string, CreateRoleKey>> = {
  SUPER_ADMIN: 'SA',
  TOHFA_ADMIN: 'TA',
  FARMER_ADMIN: 'FA',
  MAIN_WH_ADMIN: 'MW',
  SUB_WH_ADMIN: 'SW',
};

const ADMIN_ROLE_LABEL_KEY: Readonly<Record<CreateRoleKey, StaffStringKey>> = {
  SA: 'adminAccountCreate.role.SA',
  TA: 'adminAccountCreate.role.TA',
  FA: 'adminAccountCreate.role.FA',
  MW: 'adminAccountCreate.role.MW',
  SW: 'adminAccountCreate.role.SW',
};

const ADMIN_STATUS_KEY: Readonly<Record<AdminAccountStatus, StaffStringKey>> = {
  ACTIVE: 'adminAccounts.status.ACTIVE',
  PENDING: 'adminAccounts.status.PENDING',
  DISABLED: 'adminAccounts.status.DISABLED',
};

export function staffAccountTypeLabelKey(filter: StaffAccountTypeFilter): StaffStringKey {
  if (filter === 'ALL') return 'staffAccounts.type.all';
  if (filter === 'FLOOR_STAFF') return 'staffAccounts.type.floorStaff';
  return ADMIN_ROLE_LABEL_KEY[filter];
}

const STATUS_FILTER_LABEL: Readonly<Record<StaffAccountStatusFilter, StaffStringKey>> = {
  All: 'staffList.filter.all',
  ACTIVE: 'staffList.filter.active',
  INACTIVE: 'staffList.filter.inactive',
};

export function staffAccountStatusLabelKey(filter: StaffAccountStatusFilter): StaffStringKey {
  return STATUS_FILTER_LABEL[filter];
}

interface RowBase {
  /** Unique across both sources ('staff:<id>' / 'admin:<id>'). */
  key: string;
  id: string;
  name: string;
  /** The type tag: Floor staff, or the admin's role label. */
  typeKey: StaffStringKey;
}

/** BR-84r: a limited floor staff row has no status or phone (statusKey / tone / active null, phone undefined). */
export interface FloorStaffRow extends RowBase {
  kind: 'staff';
  statusKey: StaffStringKey | null;
  tone: Tone | null;
  active: boolean | null;
  phone: string | null | undefined;
  staff: StaffMember;
}

export interface AdminAccountRow extends RowBase {
  kind: 'admin';
  statusKey: StaffStringKey;
  tone: Tone;
  active: boolean;
  /** Always null: the admin directory sends no phone. */
  phone: null;
  admin: { role: CreateRoleKey; roleCodes: readonly string[]; status: AdminAccountStatus };
  /** Farmer Admin zone names, '' when none. */
  zonesText: string;
}

export type StaffAccountRow = FloorStaffRow | AdminAccountRow;

export interface StaffAccountFilters {
  q: string;
  status: StaffAccountStatusFilter;
  type: StaffAccountTypeFilter;
  /** A warehouse the viewer picked (not the locked scope). */
  warehouseId: string | undefined;
}

/** Which source the caller may request (docs/rbac.json codes only). */
export function staffAccountSources(can: PermissionCheck): { staff: boolean; admins: boolean } {
  return { staff: can(STAFF_CODES.listView), admins: can(STAFF_CODES.manage) && canOpenAdminDirectory(can) };
}

function staffRow(staff: StaffMember): FloorStaffRow {
  const known = staff.status !== undefined;
  const active = staff.status === 'ACTIVE';
  return {
    kind: 'staff',
    key: `staff:${staff.id}`,
    id: staff.id,
    name: staff.name,
    typeKey: 'staffAccounts.type.floorStaff',
    statusKey: !known ? null : active ? 'staffList.statusActive' : 'staffList.statusInactive',
    tone: !known ? null : active ? 'success' : 'danger',
    active: known ? active : null,
    phone: staff.phone,
    staff,
  };
}

function adminRow(dto: AdminDirectoryItem): AdminAccountRow | null {
  const role = ROLE_TYPE_BY_CODE[dto.roleCode];
  if (role === undefined) return null;
  const status = dto.status;
  return {
    kind: 'admin',
    key: `admin:${dto.id}`,
    id: dto.id,
    name: dto.fullName,
    typeKey: ADMIN_ROLE_LABEL_KEY[role],
    statusKey: ADMIN_STATUS_KEY[status],
    tone: status === 'ACTIVE' ? 'success' : status === 'PENDING' ? 'warning' : 'danger',
    active: status === 'ACTIVE',
    phone: null,
    admin: { role, roleCodes: [...dto.roles], status },
    zonesText: dto.zones.map((zone) => zone.name).join(', '),
  };
}

function matchesSearch(row: StaffAccountRow, q: string, labelOf: (key: StaffStringKey) => string): boolean {
  if (q === '') return true;
  const fields = [row.name, labelOf(row.typeKey)];
  if (row.kind === 'staff') fields.push(...(row.staff.staffCode === undefined ? [] : [row.staff.staffCode]), row.staff.designation);
  else for (const code of row.admin.roleCodes) fields.push(code);
  return fields.some((f) => f.toLowerCase().includes(q));
}

function matchesType(row: StaffAccountRow, type: StaffAccountTypeFilter): boolean {
  if (type === 'ALL') return true;
  if (type === 'FLOOR_STAFF') return row.kind === 'staff';
  return row.kind === 'admin' && row.admin.role === type;
}

function matchesStatus(row: StaffAccountRow, status: StaffAccountStatusFilter): boolean {
  if (status === 'All') return true;
  // BR-84r: a limited row has no status; the server already applied the status filter to the request.
  if (row.active === null) return true;
  return status === 'ACTIVE' ? row.active : !row.active;
}

function compareRows(a: StaffAccountRow, b: StaffAccountRow): number {
  const byName = a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  if (byName !== 0) return byName;
  if (a.kind !== b.kind) return a.kind === 'staff' ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** One name-ordered list of the loaded rows of both sources, filtered. */
export function mergeStaffAccounts(input: {
  staff: readonly StaffMember[];
  admins: readonly AdminDirectoryItem[];
  filters: StaffAccountFilters;
  labelOf: (key: StaffStringKey) => string;
}): StaffAccountRow[] {
  const { filters, labelOf } = input;
  const q = filters.q.trim().toLowerCase();
  const rows: StaffAccountRow[] = input.staff
    // A limited row (BR-84r) has no warehouse; the request itself was narrowed to the picked one.
    .filter((s) => filters.warehouseId === undefined || s.warehouseId === undefined || s.warehouseId === filters.warehouseId)
    .map(staffRow);
  if (filters.warehouseId === undefined) {
    for (const dto of input.admins) {
      const row = adminRow(dto);
      if (row !== null) rows.push(row);
    }
  }
  return rows.filter((r) => matchesType(r, filters.type) && matchesStatus(r, filters.status) && matchesSearch(r, q, labelOf)).sort(compareRows);
}

/** A count to show for one source, or undefined (a dash) when it would not be true. */
export function sourceCount(input: {
  loaded: number;
  hasMore: boolean;
  serverTotal: number | undefined;
  enabled?: boolean | undefined;
  isLoading?: boolean | undefined;
  failed?: boolean | undefined;
}): number | undefined {
  if (input.enabled === false || input.isLoading === true || input.failed === true) return undefined;
  if (input.serverTotal !== undefined) return input.serverTotal;
  return input.hasMore ? undefined : input.loaded;
}

/**
 * The "Active staff" tile: active floor staff (the roll-call headcount) plus ACTIVE admin accounts,
 * counted only when every admin row is loaded; otherwise undefined rather than a wrong number.
 */
export function activeAccountCount(input: {
  floorActive: number | undefined;
  admins: readonly AdminDirectoryItem[];
  adminsEnabled: boolean;
  adminsLoading: boolean;
  adminsFailed: boolean;
  adminsHasMore: boolean;
  warehousePicked: boolean;
}): number | undefined {
  if (input.floorActive === undefined) return undefined;
  if (input.warehousePicked || !input.adminsEnabled) return input.floorActive;
  if (input.adminsLoading || input.adminsFailed || input.adminsHasMore) return undefined;
  let active = input.floorActive;
  for (const dto of input.admins) {
    if (adminRow(dto)?.active === true) active += 1;
  }
  return active;
}

export interface SourceState {
  enabled: boolean;
  failed: boolean;
  /** Outside this caller's Staff list by design (a floor-staff-only caller's admin directory): no notice. */
  quiet?: boolean | undefined;
}

/** Floor staff only (a Sub Warehouse Admin, BR-84): the admin directory is not part of its list. */
export function isFloorStaffOnly(sources: { staff: boolean; admins: boolean }): boolean {
  return sources.staff && !sources.admins;
}

/** The counts line: floor staff alone when the list has no admin source by design. */
export function staffCountsKey(sources: { staff: boolean; admins: boolean }): StaffStringKey {
  return isFloorStaffOnly(sources) ? 'staffAccounts.countsStaffOnly' : 'staffAccounts.counts';
}

export interface SourceNotice {
  source: 'staff' | 'admins';
  reason: 'forbidden' | 'failed';
  key: StaffStringKey;
}

const NOTICE_KEY: Readonly<Record<SourceNotice['source'], Record<SourceNotice['reason'], StaffStringKey>>> = {
  staff: { forbidden: 'staffAccounts.notice.staffForbidden', failed: 'staffAccounts.notice.staffFailed' },
  admins: { forbidden: 'staffAccounts.notice.adminsForbidden', failed: 'staffAccounts.notice.adminsFailed' },
};

/** One notice per source the list is missing: not requested (no code) or failed. */
export function sourceNotices(input: { staff: SourceState; admins: SourceState }): SourceNotice[] {
  const notices: SourceNotice[] = [];
  for (const source of ['staff', 'admins'] as const) {
    const state = input[source];
    if (!state.enabled && state.quiet === true) continue;
    const reason = !state.enabled ? 'forbidden' : state.failed ? 'failed' : null;
    if (reason !== null) notices.push({ source, reason, key: NOTICE_KEY[source][reason] });
  }
  return notices;
}

export type MergedViewState = 'denied' | 'loading' | 'error' | 'empty' | 'ready';

/** denied: no source may be requested; ready: any row; loading: first page pending; error: every requested source failed. */
export function mergedViewState(input: {
  rowCount: number;
  staff: SourceState & { isLoading: boolean };
  admins: SourceState & { isLoading: boolean };
}): MergedViewState {
  const requested = [input.staff, input.admins].filter((s) => s.enabled);
  if (requested.length === 0) return 'denied';
  if (input.rowCount > 0) return 'ready';
  if (requested.some((s) => s.isLoading)) return 'loading';
  if (requested.every((s) => s.failed)) return 'error';
  return 'empty';
}

/** Whether to fetch the next admin directory page without a click. */
export function adminAutoFetchAllowed(input: { loaded: number; hasMore: boolean }): boolean {
  return input.hasMore && input.loaded < ADMIN_DIRECTORY_PAGE_LIMIT * ADMIN_DIRECTORY_MAX_PAGES;
}
