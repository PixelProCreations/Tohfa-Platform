/**
 * The merged Staff roster sources for the hub and the Staff Directory: the web side of mobile
 * useStaffData.ts (useStaffWarehouses, useStaffList, useAdminAccountsDirectory). Provided per view
 * (`providers: [StaffRoster]`), so each view owns its own pages and in-flight requests.
 *
 * - Floor staff: GET /v1/admin/warehouse-staff, server filtered (warehouse, status, q) and cursor
 *   paged by STAFF_LIST_PAGE_LIMIT; only when staffAccountSources(can).staff.
 * - Admin directory: GET /v1/admin/accounts unfiltered, walked automatically while
 *   adminAutoFetchAllowed; past that cap loadMoreAdmins() is the "Load more admin accounts" button.
 *   Only when staffAccountSources(can).admins.
 * - Warehouse names: GET /v1/warehouses only with warehouse.all.view (a Sub gets none).
 *
 * Every decision (which source, mapping, counts, notices) lives in the tested logic files; this
 * class only sends the requests and holds their answers.
 */
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import type { AdminAccountListItemDto } from '../admin-accounts/admin-accounts.api';
import { AdminAccountsService } from '../admin-accounts/admin-accounts.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import type { AttendanceStatusCode } from './workforce-attendance.api';
import { attendanceBadgeClass, attendanceStatusLabel } from './workforce-attendance.logic';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import {
  ADMIN_DIRECTORY_PAGE_LIMIT,
  adminAutoFetchAllowed,
  staffAccountSources,
  type StaffAccountRow,
} from './workforce-staff-merge.logic';
import { STAFF_LIST_PAGE_LIMIT, type StaffReadDto, type StaffStatus } from './workforce-staff.api';
import {
  makeWarehouseNameOf,
  staffRowA11yLabel,
  staffRowMeta,
  staffScopeOf,
  toStaffMember,
  toneBadgeClass,
  type WarehouseScope,
} from './workforce-staff.logic';
import { WorkforceStaffService } from './workforce-staff.service';
import { st } from './workforce-staff.strings';
import { STAFF_CODES, type PermissionCheck } from './workforce.logic';

/** One merged row, ready for a table cell (both views draw the same row). */
export interface RosterRowView {
  key: string;
  kind: 'staff' | 'admin';
  id: string;
  name: string;
  meta: string;
  typeLabel: string;
  /** BR-84r: null for a limited floor staff row (no status in the response). */
  statusLabel: string | null;
  statusClass: string;
  /** Today's mark (hub only, with admin.staff.attendance.view and a roll call entry); null = no badge. */
  attendanceLabel: string | null;
  attendanceClass: string;
  a11y: string;
}

/**
 * Mobile StaffScreen renderCard / renderAdminCard and StaffListScreen StaffRow / AdminRow as one
 * view model. `todayOf` is undefined where mobile draws no attendance badge.
 */
export function rosterRowView(
  row: StaffAccountRow,
  withWarehouse: boolean,
  todayOf?: (staffId: string) => AttendanceStatusCode | null | undefined,
): RosterRowView {
  if (row.kind === 'staff') {
    const mark = todayOf?.(row.staff.id);
    return {
      key: row.key,
      kind: 'staff',
      id: row.id,
      name: row.name,
      meta: staffRowMeta(row.staff, withWarehouse),
      typeLabel: st(row.typeKey),
      statusLabel: row.statusKey === null ? null : st(row.statusKey),
      statusClass: toneBadgeClass(row.tone),
      attendanceLabel: mark === undefined ? null : attendanceStatusLabel(mark),
      attendanceClass: mark === undefined ? '' : attendanceBadgeClass(mark),
      a11y: staffRowA11yLabel(row.staff),
    };
  }
  const statusLabel = st(row.statusKey);
  const typeLabel = st(row.typeKey);
  return {
    key: row.key,
    kind: 'admin',
    id: row.id,
    name: row.name,
    meta: row.zonesText === '' ? st('staffAccounts.adminMetaNoZone') : st('staffAccounts.adminMeta', { zones: row.zonesText }),
    typeLabel,
    statusLabel,
    statusClass: toneBadgeClass(row.tone),
    attendanceLabel: null,
    attendanceClass: '',
    a11y: st('staffAccounts.rowA11y', { name: row.name, type: typeLabel, status: statusLabel }),
  };
}

/** The server filters of the floor staff read. */
export interface StaffRosterQuery {
  warehouseId: string | undefined;
  status: StaffStatus | undefined;
  q: string;
}

@Injectable()
export class StaffRoster {
  private readonly staffApi = inject(WorkforceStaffService);
  private readonly attendanceApi = inject(WorkforceAttendanceService);
  private readonly adminApi = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly can: PermissionCheck = (code) => this.rbac.can(code);
  /** The warehouse the active role assignment is bound to; {} = every warehouse it may see. */
  readonly scope: WarehouseScope = staffScopeOf(this.auth.user()?.roles ?? [], this.auth.activeRole());
  readonly sources = staffAccountSources(this.can);
  readonly canListWarehouses = this.can(STAFF_CODES.warehouseList);

  // ─── Warehouses (mobile useStaffWarehouses) ────────────────────────────────
  readonly warehouses = signal<WarehouseDto[]>([]);
  readonly nameOf = computed(() => makeWarehouseNameOf(this.scope, this.warehouses()));

  // ─── Floor staff (mobile useStaffList) ─────────────────────────────────────
  private readonly staffDtos = signal<StaffReadDto[]>([]);
  readonly staffItems = computed(() => {
    const nameOf = this.nameOf();
    return this.staffDtos().map((dto) => toStaffMember(dto, nameOf));
  });
  /** First page pending. */
  readonly staffLoading = signal(false);
  readonly staffError = signal<unknown>(null);
  readonly staffHasMore = signal(false);
  readonly staffPaging = signal(false);
  private staffCursor: string | null = null;
  private staffQuery: StaffRosterQuery = { warehouseId: undefined, status: undefined, q: '' };
  private staffSub?: Subscription | undefined;

  // ─── Admin directory (mobile useAdminAccountsDirectory) ────────────────────
  readonly adminItems = signal<AdminAccountListItemDto[]>([]);
  /** `summary.total` of the first page. */
  readonly adminTotal = signal<number | undefined>(undefined);
  readonly adminLoading = signal(false);
  readonly adminError = signal<unknown>(null);
  readonly adminHasMore = signal(false);
  readonly adminPaging = signal(false);
  private adminCursor: string | null = null;
  private adminSub?: Subscription | undefined;

  /** Whether "Load more admin accounts" shows (past the automatic walk). */
  readonly showLoadMoreAdmins = computed(
    () => this.sources.admins && this.adminHasMore() && !adminAutoFetchAllowed({ loaded: this.adminItems().length, hasMore: this.adminHasMore() }),
  );

  loadWarehouses(): void {
    if (!this.canListWarehouses) return;
    this.attendanceApi
      .warehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (list) => this.warehouses.set(list), error: () => undefined });
  }

  /** A new floor staff query: drops the loaded pages and reads the first one. */
  loadStaff(query: StaffRosterQuery): void {
    this.staffQuery = query;
    this.staffSub?.unsubscribe();
    this.staffDtos.set([]);
    this.staffCursor = null;
    this.staffHasMore.set(false);
    this.staffError.set(null);
    this.staffPaging.set(false);
    if (!this.sources.staff) {
      this.staffLoading.set(false);
      return;
    }
    this.staffLoading.set(true);
    this.fetchStaff();
  }

  refreshStaff(): void {
    this.loadStaff(this.staffQuery);
  }

  loadMoreStaff(): void {
    if (!this.sources.staff || !this.staffHasMore() || this.staffPaging() || this.staffLoading()) return;
    this.staffPaging.set(true);
    this.staffError.set(null);
    this.fetchStaff();
  }

  private fetchStaff(): void {
    const q = this.staffQuery.q.trim();
    this.staffSub = this.staffApi
      .list({
        warehouseId: this.staffQuery.warehouseId,
        status: this.staffQuery.status,
        q: q === '' ? undefined : q,
        cursor: this.staffCursor ?? undefined,
        limit: STAFF_LIST_PAGE_LIMIT,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.staffDtos.update((items) => [...items, ...page.items]);
          this.staffCursor = page.page.nextCursor;
          this.staffHasMore.set(page.page.hasMore && page.page.nextCursor !== null);
          this.staffLoading.set(false);
          this.staffPaging.set(false);
        },
        error: (err: unknown) => {
          this.staffError.set(err);
          this.staffLoading.set(false);
          this.staffPaging.set(false);
        },
      });
  }

  /** The admin directory from its first page, walked automatically up to the cap. */
  loadAdmins(): void {
    this.adminSub?.unsubscribe();
    this.adminItems.set([]);
    this.adminTotal.set(undefined);
    this.adminCursor = null;
    this.adminHasMore.set(false);
    this.adminError.set(null);
    this.adminPaging.set(false);
    if (!this.sources.admins) {
      this.adminLoading.set(false);
      return;
    }
    this.adminLoading.set(true);
    this.fetchAdmins();
  }

  loadMoreAdmins(): void {
    if (!this.sources.admins || !this.adminHasMore() || this.adminPaging() || this.adminLoading()) return;
    this.adminPaging.set(true);
    this.adminError.set(null);
    this.fetchAdmins();
  }

  private fetchAdmins(): void {
    this.adminSub = this.adminApi
      .listAdminAccounts({ limit: ADMIN_DIRECTORY_PAGE_LIMIT, cursor: this.adminCursor ?? undefined })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          const first = this.adminCursor === null;
          this.adminItems.update((items) => [...items, ...page.items]);
          if (first) this.adminTotal.set(page.summary.total);
          this.adminCursor = page.page.nextCursor;
          const hasMore = page.page.hasMore && page.page.nextCursor !== null;
          this.adminHasMore.set(hasMore);
          this.adminLoading.set(false);
          this.adminPaging.set(false);
          if (adminAutoFetchAllowed({ loaded: this.adminItems().length, hasMore })) {
            this.adminPaging.set(true);
            this.fetchAdmins();
          }
        },
        error: (err: unknown) => {
          this.adminError.set(err);
          this.adminLoading.set(false);
          this.adminPaging.set(false);
        },
      });
  }

  /** Both sources again (the error state's Retry). */
  refreshAll(): void {
    this.refreshStaff();
    this.loadAdmins();
  }

  retrySource(source: 'staff' | 'admins'): void {
    if (source === 'staff') this.refreshStaff();
    else this.loadAdmins();
  }
}
