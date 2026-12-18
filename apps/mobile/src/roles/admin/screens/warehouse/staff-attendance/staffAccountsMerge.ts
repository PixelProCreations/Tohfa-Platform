/**
 * The Staff list as ONE list: warehouse floor staff (GET /admin/warehouse-staff)
 * and admin accounts (GET /admin/accounts), each row tagged with its type and
 * status. Used by StaffScreen (the roster preview) and StaffListScreen (the
 * full directory).
 *
 * Which source is requested is decided only from docs/rbac.json codes:
 *   floor staff     admin.staff.list_view                       (SA/TOHFA all, MAIN own, SUB own; FA none)
 *   admin accounts  admin.staff.manage AND (admin.staff.list_view | role.definition.view)
 * Admin rows are for roster maintainers only (SA, TOHFA, MAIN hold manage): a Sub
 * Warehouse Admin holds the roster read since BR-84 (2026-12-11) to run its own
 * warehouse's floor staff, and gets no admin-account rows here. GET /admin/accounts
 * itself is unchanged (the separate Admin Accounts module, role.definition.view).
 * A source the caller may not request is never sent, and the screen says so in
 * a notice instead of going blank. The server enforces both again.
 *
 * Merge and pagination (decided here, documented once):
 *   - Floor staff stay server-filtered and cursor paged as before (status,
 *     warehouse, and `q` on name or staff code); "Load more floor staff" loads
 *     the next page.
 *   - The admin directory is small, so it is fetched unfiltered and walked to
 *     the end automatically, up to ADMIN_DIRECTORY_MAX_PAGES pages of
 *     ADMIN_DIRECTORY_PAGE_LIMIT (a transport cap, not a business threshold).
 *     Past the cap a "Load more admin accounts" button stays, so nothing is
 *     silently truncated. Search, status and type filters apply to admin rows
 *     here on the client, which is what lets a search match a role label.
 *   - Loaded rows of both sources are sorted together by name (then floor
 *     staff before admin, then id), so the order does not depend on which
 *     response arrived first. A later floor-staff page can insert rows above
 *     admin rows already shown; that is the price of one name-ordered list.
 *   - An admin account has no warehouse binding (the API sends role codes and
 *     Farmer Admin zones only), so a picked warehouse drops admin rows rather
 *     than inventing a binding.
 *   - An admin row never carries a mobile: the API does not send one.
 *
 * Status: Active = ACTIVE (both kinds). Inactive = a floor staff INACTIVE, or
 * an admin DISABLED or PENDING (a pending account cannot sign in yet).
 *
 * No React and no react-native import: tests/staff_accounts_merge.test.ts runs
 * it in plain Node.
 */
import type { AdminAccountListItemDto } from '../../../api/adminAccounts';
import type { TranslationKey } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { canOpenAdminDirectory } from '../../dashboard/admin-accounts/adminAccountsModel';
import { statusLabelKey, toAdminAccountData } from '../../dashboard/admin-accounts/adminAccountsFlowModel';
import type { AdminAccountData, AdminRoleType } from '../../dashboard/CreateAdminAccountScreen';
import type { StaffMember } from './types';

/** Transport page size for GET /admin/accounts (the server maximum is 100). */
export const ADMIN_DIRECTORY_PAGE_LIMIT = 100;
/** How many directory pages are fetched without a tap (a transport cap, not a business rule). */
export const ADMIN_DIRECTORY_MAX_PAGES = 5;

/** The floor-staff roster code (docs/rbac.json). */
const STAFF_LIST_CODE = 'admin.staff.list_view';
/** Roster maintenance (docs/rbac.json): gates the admin-account rows of this list. */
const STAFF_MANAGE_CODE = 'admin.staff.manage';

export type StaffAccountStatusFilter = 'All' | 'ACTIVE' | 'INACTIVE';
/** 'FLOOR_STAFF' or one admin role badge (the highest role the server reports). */
export type StaffAccountTypeFilter = 'ALL' | 'FLOOR_STAFF' | AdminRoleType;

const ADMIN_ROLE_TYPES: readonly AdminRoleType[] = ['SA', 'TA', 'FA', 'MW', 'SW'];
export const STAFF_ACCOUNT_TYPE_FILTERS: readonly StaffAccountTypeFilter[] = ['ALL', 'FLOOR_STAFF', ...ADMIN_ROLE_TYPES];

const ADMIN_ROLE_LABEL_KEY: Record<AdminRoleType, TranslationKey> = {
  SA: 'adminAccountCreate.role.SA',
  TA: 'adminAccountCreate.role.TA',
  FA: 'adminAccountCreate.role.FA',
  MW: 'adminAccountCreate.role.MW',
  SW: 'adminAccountCreate.role.SW',
};

export function staffAccountTypeLabelKey(filter: StaffAccountTypeFilter): TranslationKey {
  if (filter === 'ALL') return 'staffAccounts.type.all';
  if (filter === 'FLOOR_STAFF') return 'staffAccounts.type.floorStaff';
  return ADMIN_ROLE_LABEL_KEY[filter];
}

export type StaffAccountTone = 'success' | 'danger' | 'warning';

interface RowBase {
  /** Unique across both sources ('staff:<id>' / 'admin:<id>'). */
  key: string;
  id: string;
  name: string;
  /** The type tag: Floor staff, or the admin's role label. */
  typeKey: TranslationKey;
}

/**
 * BR-84r: a floor staff row of a limited read (no admin.staff.manage) has no
 * status or phone: statusKey / tone / active are null and phone undefined, so
 * no badge is drawn for a status the server did not send.
 */
export interface FloorStaffRow extends RowBase {
  kind: 'staff';
  statusKey: TranslationKey | null;
  tone: StaffAccountTone | null;
  active: boolean | null;
  /** The phone as the roster returns it (null: none); undefined in a limited read. */
  phone: string | null | undefined;
  staff: StaffMember;
}

export interface AdminAccountRow extends RowBase {
  kind: 'admin';
  statusKey: TranslationKey;
  tone: StaffAccountTone;
  active: boolean;
  /** Always null: the admin directory sends no phone. */
  phone: null;
  admin: AdminAccountData;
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
export function staffAccountSources(can: Can): { staff: boolean; admins: boolean } {
  return { staff: can(STAFF_LIST_CODE), admins: can(STAFF_MANAGE_CODE) && canOpenAdminDirectory(can) };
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

function adminRow(dto: AdminAccountListItemDto): AdminAccountRow | null {
  const data = toAdminAccountData(dto);
  if (data === null || data.id === undefined) return null;
  const status = dto.status;
  return {
    kind: 'admin',
    key: `admin:${data.id}`,
    id: data.id,
    name: data.fullName,
    typeKey: ADMIN_ROLE_LABEL_KEY[data.role],
    statusKey: statusLabelKey(status),
    tone: status === 'ACTIVE' ? 'success' : status === 'PENDING' ? 'warning' : 'danger',
    active: status === 'ACTIVE',
    phone: null,
    // AdminAccountData.mobile is the "no value" dash, never a number; the row exposes `phone: null` instead.
    admin: data,
    zonesText: data.warehouse ?? '',
  };
}

function matchesSearch(row: StaffAccountRow, q: string, labelOf: (key: TranslationKey) => string): boolean {
  if (q === '') return true;
  const fields = [row.name, labelOf(row.typeKey)];
  if (row.kind === 'staff') fields.push(...(row.staff.staffCode === undefined ? [] : [row.staff.staffCode]), row.staff.designation);
  else for (const code of row.admin.roleCodes ?? []) fields.push(code);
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
  admins: readonly AdminAccountListItemDto[];
  filters: StaffAccountFilters;
  labelOf: (key: TranslationKey) => string;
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
  return rows
    .filter((r) => matchesType(r, filters.type) && matchesStatus(r, filters.status) && matchesSearch(r, q, labelOf))
    .sort(compareRows);
}

/**
 * A count to show for one source, or undefined (drawn as a dash) when it would
 * not be true: not requested, loading, failed, or more pages left with no total.
 */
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
 * The "Active staff" tile: every ACTIVE row of the merged list, i.e. active
 * floor staff (the roll-call headcount) plus ACTIVE admin accounts. GET
 * /admin/accounts sends only an all-statuses total, so admins are counted from
 * the loaded rows, and only when all of them are loaded; otherwise undefined
 * (drawn as a dash) rather than a wrong number. A picked warehouse drops admin
 * rows exactly as mergeStaffAccounts does. A source the caller may not request
 * contributes nothing.
 */
export function activeAccountCount(input: {
  floorActive: number | undefined;
  admins: readonly AdminAccountListItemDto[];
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
  /**
   * The source is outside this caller's Staff list by design, not missing: no
   * "not listed for your account" notice. Set for the admin directory when the
   * caller lists floor staff only (a Sub Warehouse Admin, BR-84).
   */
  quiet?: boolean | undefined;
}

/** Floor staff only (a Sub Warehouse Admin, BR-84): the admin directory is not part of its list. */
export function isFloorStaffOnly(sources: { staff: boolean; admins: boolean }): boolean {
  return sources.staff && !sources.admins;
}

/** The counts line: floor staff alone when the list has no admin source by design. */
export function staffCountsKey(sources: { staff: boolean; admins: boolean }): TranslationKey {
  return isFloorStaffOnly(sources) ? 'staffAccounts.countsStaffOnly' : 'staffAccounts.counts';
}

export interface SourceNotice {
  source: 'staff' | 'admins';
  reason: 'forbidden' | 'failed';
  key: TranslationKey;
}

const NOTICE_KEY: Record<SourceNotice['source'], Record<SourceNotice['reason'], TranslationKey>> = {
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

/**
 * denied: neither source may be requested. ready: any row to show. loading:
 * a requested source is still on its first page. error: every requested source
 * failed. Otherwise empty (a single failed source is reported by its notice).
 */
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

/** Whether to fetch the next admin directory page without a tap. */
export function adminAutoFetchAllowed(input: { loaded: number; hasMore: boolean }): boolean {
  return input.hasMore && input.loaded < ADMIN_DIRECTORY_PAGE_LIMIT * ADMIN_DIRECTORY_MAX_PAGES;
}
