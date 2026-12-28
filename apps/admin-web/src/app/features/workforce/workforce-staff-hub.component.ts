/**
 * Staff hub (`/workforce`, no view): the Super Admin mobile StaffScreen (M14-S01), live.
 *
 * - ONE merged roster: floor staff (GET /v1/admin/warehouse-staff, admin.staff.list_view) and admin
 *   accounts (GET /v1/admin/accounts, staffAccountSources), merged by mergeStaffAccounts. A floor
 *   staff row opens Staff Detail; an admin row opens the Admin Accounts module's detail. A source
 *   the caller may not request is never sent; the list shows its notice instead.
 * - KPI tiles (admin.staff.attendance.view) come from today's roll call: Active staff
 *   (activeAccountCount over the roll-call headcount), Present today, Absent (absent + leave).
 *   Today's attendance badge per floor staff row comes from the same roll call.
 * - Status chips All / Active / Inactive and the name / Staff ID search are server filters of the
 *   floor staff read (the search lightly debounced, as mobile).
 * - With warehouse.all.view and no bound warehouse, a warehouse selector narrows the roster and the
 *   roll call (mobile ScopeHeader); a picked warehouse drops the admin rows (no warehouse binding).
 * - Entries: Attendance, Attendance History, View All Staff, and System Roles / Assign Access only
 *   for roster maintainers (staffHubShowsRoles). Add Staff (admin.staff.manage) opens Create account
 *   when a login may be created, else the Add Staff form (mobile StaffFlow onAddStaff).
 * No role name decides anything: every gate is a docs/rbac.json code through RbacService.can.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Subscription } from 'rxjs';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import type { RollCallDto } from './workforce-attendance.api';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';
import {
  STAFF_ACCOUNT_STATUS_FILTERS,
  activeAccountCount,
  isFloorStaffOnly,
  mergeStaffAccounts,
  mergedViewState,
  sourceCount,
  sourceNotices,
  staffCountsKey,
  type StaffAccountStatusFilter,
} from './workforce-staff-merge.logic';
import { StaffRoster, rosterRowView, type RosterRowView } from './workforce-staff-roster';
import {
  absentTotal,
  addStaffTarget,
  attendanceByStaff,
  canManageStaff,
  isStaffWarehouseLocked,
  staffHubShowsRoles,
  staffStatusLabel,
  staffWarehouseFilter,
} from './workforce-staff.logic';
import { st } from './workforce-staff.strings';
import { STAFF_CODES, istToday, workforceInitials } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

/** Wait this long after the last keystroke before searching (UI pacing, not a business rule). */
const SEARCH_DEBOUNCE_MS = 350;

@Component({
  selector: 'tohfa-workforce-staff-hub',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, WorkforceNotAvailableComponent],
  providers: [StaffRoster],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-roster.css'],
  template: `
    <tohfa-wf-not-available *ngIf="!anySource" [message]="st('staffAccounts.denied')"></tohfa-wf-not-available>

    <ng-container *ngIf="anySource">
      <header class="wf-page-header">
        <div class="wf-title-wrap">
          <span class="wf-title-chip" aria-hidden="true">
            <span class="material-symbols-outlined">groups</span>
          </span>
          <div>
            <h1 class="wf-title">{{ st('staff.list.title') }}</h1>
            <p class="wf-page-sub">{{ scopeLabel() }}</p>
          </div>
        </div>
        <div class="wf-actions">
          <label *ngIf="showWarehousePicker" class="sr-field">
            <span class="label">{{ st('staff.filters.warehouse') }}</span>
            <select
              class="select wf-filter-select"
              [value]="selectedWarehouseId() ?? ''"
              (change)="pickWarehouse($any($event.target).value)"
            >
              <option value="">{{ st('staff.scope.all') }}</option>
              <option *ngFor="let wh of roster.warehouses()" [value]="wh.id">{{ wh.name }}</option>
            </select>
          </label>
          <button *ngIf="canAddStaff" type="button" class="btn btn-primary" (click)="addStaff()">
            <span class="material-symbols-outlined" aria-hidden="true">person_add</span>
            {{ st('staff.list.add') }}
          </button>
          <button type="button" class="btn btn-outline" (click)="nav.back()">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            {{ w['workforce.back'] }}
          </button>
        </div>
      </header>

      <div *ngIf="attendanceAllowed" class="wf-kpi-grid cols-3">
        <div class="wf-kpi-card tone-info">
          <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">badge</span></span>
          <div>
            <p class="wf-kpi-val">{{ kpi(activeCount()) }}</p>
            <p class="wf-kpi-lbl">{{ st('staff.kpi.active') }}</p>
          </div>
        </div>
        <div class="wf-kpi-card tone-ok">
          <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">how_to_reg</span></span>
          <div>
            <p class="wf-kpi-val">{{ kpi(summary()?.present) }}</p>
            <p class="wf-kpi-lbl">{{ st('staff.kpi.presentToday') }}</p>
          </div>
        </div>
        <div class="wf-kpi-card tone-err">
          <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">person_off</span></span>
          <div>
            <p class="wf-kpi-val">{{ kpi(absent()) }}</p>
            <p class="wf-kpi-lbl">{{ st('staff.kpi.absent') }}</p>
          </div>
        </div>
      </div>

      <section *ngIf="attendanceAllowed || roster.sources.staff || showRoles" class="wf-panel">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">bolt</span>
            {{ st('staff.sa.quickActions') }}
          </h2>
        </div>
        <div class="wf-panel-body wf-quick-grid">
          <button *ngIf="attendanceAllowed" type="button" class="wf-quick-tile" (click)="nav.go('attendance', { filter: 'All' })">
            <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">calendar_month</span></span>
            <span>
              {{ st('staff.list.attendanceBanner') }}
              <span class="sr-sub">{{ st('staff.list.attendanceBannerSub') }}</span>
            </span>
            <span class="material-symbols-outlined wf-quick-chevron" aria-hidden="true">chevron_right</span>
          </button>
          <button *ngIf="attendanceAllowed" type="button" class="wf-quick-tile" (click)="nav.go('history')">
            <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">history</span></span>
            <span>{{ st('staff.history.title') }}</span>
            <span class="material-symbols-outlined wf-quick-chevron" aria-hidden="true">chevron_right</span>
          </button>
          <button *ngIf="roster.sources.staff" type="button" class="wf-quick-tile" (click)="nav.go('list')">
            <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">badge</span></span>
            <span>{{ st('staff.list.viewAll') }}</span>
            <span class="material-symbols-outlined wf-quick-chevron" aria-hidden="true">chevron_right</span>
          </button>
          <ng-container *ngIf="showRoles">
            <button type="button" class="wf-quick-tile" (click)="nav.go('roles')">
              <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">groups</span></span>
              <span>{{ st('staffAccess.quick.roles') }}</span>
              <span class="material-symbols-outlined wf-quick-chevron" aria-hidden="true">chevron_right</span>
            </button>
            <button type="button" class="wf-quick-tile" (click)="nav.go('assign-access')">
              <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">person</span></span>
              <span>{{ st('staffAccess.quick.assignAccess') }}</span>
              <span class="material-symbols-outlined wf-quick-chevron" aria-hidden="true">chevron_right</span>
            </button>
          </ng-container>
        </div>
      </section>

      <section class="wf-panel">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            {{ st('staff.list.sectionTitle') }}
          </h2>
          <div class="wf-actions">
            <span class="badge badge-muted">{{ countsLine() }}</span>
            <button *ngIf="roster.sources.staff" type="button" class="link-btn" (click)="nav.go('list')">
              {{ st('staff.list.viewAll') }} →
            </button>
          </div>
        </div>
        <div class="wf-panel-body">
          <div class="sr-toolbar">
            <div class="sr-chips" role="tablist">
              <button
                *ngFor="let f of statusFilters"
                type="button"
                role="tab"
                class="sr-chip"
                [class.active]="statusFilter() === f"
                [attr.aria-selected]="statusFilter() === f"
                (click)="pickStatus(f)"
              >
                {{ statusFilterLabel(f) }}
              </button>
            </div>
            <div class="wf-search-box">
              <span class="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                class="input"
                type="search"
                autocomplete="off"
                [attr.aria-label]="st('staff.list.searchPlaceholder')"
                [placeholder]="st('staff.list.searchPlaceholder')"
                [value]="searchInput()"
                (input)="onSearch($any($event.target).value)"
              />
            </div>
          </div>

          <div *ngFor="let n of notices()" class="sr-notice" role="status">
            <span>{{ st(n.key) }}</span>
            <button *ngIf="n.reason === 'failed'" type="button" class="btn btn-outline btn-sm" (click)="roster.retrySource(n.source)">
              {{ st('staffAccounts.notice.retry') }}
            </button>
          </div>

          <tohfa-customer-state *ngIf="view() === 'loading'" kind="loading"></tohfa-customer-state>
          <tohfa-customer-state
            *ngIf="view() === 'error'"
            kind="error"
            [message]="errorText()"
            (retry)="roster.refreshAll()"
          ></tohfa-customer-state>
          <tohfa-customer-state
            *ngIf="view() === 'empty'"
            kind="empty"
            icon="groups"
            [title]="st('staffAccounts.empty.title')"
            [subtitle]="st('staffAccounts.empty.subtitle')"
          ></tohfa-customer-state>

          <ng-container *ngIf="view() === 'ready'">
            <div class="wf-table-card">
              <table class="wf-table">
                <thead>
                  <tr>
                    <th>{{ st('web.staff.col.name') }}</th>
                    <th>{{ st('web.staff.col.type') }}</th>
                    <th>{{ st('web.staff.col.status') }}</th>
                    <th *ngIf="attendanceAllowed">{{ st('staffList.todayAttendance') }}</th>
                    <th aria-hidden="true"></th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    *ngFor="let row of rows(); trackBy: trackRow"
                    class="wf-clickable"
                    tabindex="0"
                    role="button"
                    [attr.aria-label]="row.a11y"
                    (click)="open(row)"
                    (keydown.enter)="open(row)"
                  >
                    <td>
                      <div class="wf-avatar-cell">
                        <span class="wf-avatar" aria-hidden="true">{{ initials(row.name) }}</span>
                        <span>
                          {{ row.name }}
                          <span class="sr-sub">{{ row.meta }}</span>
                        </span>
                      </div>
                    </td>
                    <td><span class="badge badge-info">{{ row.typeLabel }}</span></td>
                    <td>
                      <span *ngIf="row.statusLabel !== null" class="badge" [ngClass]="row.statusClass">{{ row.statusLabel }}</span>
                    </td>
                    <td *ngIf="attendanceAllowed">
                      <span *ngIf="row.attendanceLabel !== null" class="badge" [ngClass]="row.attendanceClass">{{ row.attendanceLabel }}</span>
                    </td>
                    <td class="wf-row-arrow" aria-hidden="true">
                      <span class="material-symbols-outlined">chevron_right</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div *ngIf="(roster.sources.staff && roster.staffHasMore()) || roster.showLoadMoreAdmins()" class="btn-row start">
              <button
                *ngIf="roster.sources.staff && roster.staffHasMore()"
                type="button"
                class="btn btn-outline btn-sm"
                [disabled]="roster.staffPaging()"
                (click)="roster.loadMoreStaff()"
              >
                {{ st('staffAccounts.loadMoreStaff') }}
              </button>
              <button
                *ngIf="roster.showLoadMoreAdmins()"
                type="button"
                class="btn btn-outline btn-sm"
                [disabled]="roster.adminPaging()"
                (click)="roster.loadMoreAdmins()"
              >
                {{ st('staffAccounts.loadMoreAdmins') }}
              </button>
            </div>
          </ng-container>
        </div>
      </section>
    </ng-container>
  `,
})
export class WorkforceStaffHubComponent {
  readonly nav = inject(WorkforceNav);
  readonly roster = inject(StaffRoster);
  private readonly attendanceApi = inject(WorkforceAttendanceService);
  private readonly destroyRef = inject(DestroyRef);

  readonly st = st;
  readonly w = WORKFORCE_STRINGS;
  readonly initials = workforceInitials;
  readonly statusFilters = STAFF_ACCOUNT_STATUS_FILTERS;
  private readonly can = this.roster.can;
  private readonly scope = this.roster.scope;
  private readonly today = istToday(new Date());

  readonly anySource = this.roster.sources.staff || this.roster.sources.admins;
  readonly allowed = this.can(STAFF_CODES.listView);
  readonly attendanceAllowed = this.allowed && this.can(STAFF_CODES.attendanceView);
  readonly isMain = !isStaffWarehouseLocked(this.scope);
  readonly showWarehousePicker = this.isMain && this.roster.canListWarehouses;
  readonly showRoles = staffHubShowsRoles(this.can);
  readonly canAddStaff = canManageStaff(this.can);

  readonly statusFilter = signal<StaffAccountStatusFilter>('All');
  readonly searchInput = signal('');
  private readonly search = signal('');
  readonly selectedWarehouseId = signal<string | undefined>(undefined);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  private readonly rollCall = signal<RollCallDto | null>(null);
  private rollCallSub?: Subscription | undefined;
  readonly summary = computed(() => this.rollCall()?.summary);
  readonly absent = computed(() => absentTotal(this.summary()));
  private readonly todayByStaff = computed(() => {
    const dto = this.rollCall();
    return dto === null ? new Map<string, never>() : attendanceByStaff(dto);
  });

  /** Admin rows drop out only for a warehouse the viewer picked (an admin account has no warehouse binding). */
  private readonly pickedWarehouseId = computed(() => (this.scope.warehouseId === undefined ? this.selectedWarehouseId() : undefined));

  private readonly merged = computed(() =>
    mergeStaffAccounts({
      staff: this.roster.staffItems(),
      admins: this.roster.adminItems(),
      filters: { q: this.search(), status: this.statusFilter(), type: 'ALL', warehouseId: this.pickedWarehouseId() },
      labelOf: (key) => st(key),
    }),
  );

  readonly rows = computed<RosterRowView[]>(() => {
    const byStaff = this.todayByStaff();
    const todayOf = this.attendanceAllowed ? (id: string) => byStaff.get(id) : undefined;
    return this.merged().map((row) => rosterRowView(row, this.isMain, todayOf));
  });

  private readonly staffState = computed(() => ({
    enabled: this.roster.sources.staff,
    isLoading: this.roster.staffLoading(),
    failed: this.roster.sources.staff && this.roster.staffError() !== null,
  }));
  private readonly adminState = computed(() => ({
    enabled: this.roster.sources.admins,
    quiet: isFloorStaffOnly(this.roster.sources),
    isLoading: this.roster.adminLoading(),
    failed: this.roster.sources.admins && this.roster.adminError() !== null,
  }));

  readonly notices = computed(() => sourceNotices({ staff: this.staffState(), admins: this.adminState() }));
  readonly view = computed(() => mergedViewState({ rowCount: this.merged().length, staff: this.staffState(), admins: this.adminState() }));
  readonly errorText = computed(() => errorMessage(this.roster.staffError() ?? this.roster.adminError()));

  private readonly floorStaffCount = computed(() =>
    sourceCount({ loaded: this.roster.staffItems().length, hasMore: this.roster.staffHasMore(), serverTotal: undefined, ...this.staffState() }),
  );
  private readonly adminCount = computed(() =>
    sourceCount({ loaded: this.roster.adminItems().length, hasMore: this.roster.adminHasMore(), serverTotal: this.roster.adminTotal(), ...this.adminState() }),
  );
  readonly countsLine = computed(() =>
    st(staffCountsKey(this.roster.sources), { staff: this.kpi(this.floorStaffCount()), admins: this.kpi(this.adminCount()) }),
  );
  readonly activeCount = computed(() =>
    activeAccountCount({
      floorActive: this.summary()?.total,
      admins: this.roster.adminItems(),
      adminsEnabled: this.roster.sources.admins,
      adminsLoading: this.roster.adminLoading(),
      adminsFailed: this.adminState().failed,
      adminsHasMore: this.roster.adminHasMore(),
      warehousePicked: this.pickedWarehouseId() !== undefined,
    }),
  );

  readonly scopeLabel = computed(() => {
    const id = this.scope.warehouseId;
    if (id === undefined) {
      const picked = this.selectedWarehouseId();
      return picked === undefined ? st('staff.scope.all') : this.roster.nameOf()(picked);
    }
    return this.roster.nameOf()(id);
  });

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
    if (!this.anySource) return;
    if (this.showWarehousePicker) this.roster.loadWarehouses();
    this.loadStaff();
    this.roster.loadAdmins();
    this.loadRollCall();
  }

  private warehouseFilter(): string | undefined {
    return staffWarehouseFilter(this.scope, this.selectedWarehouseId());
  }

  private loadStaff(): void {
    if (!this.allowed) return;
    const status = this.statusFilter();
    this.roster.loadStaff({ warehouseId: this.warehouseFilter(), status: status === 'All' ? undefined : status, q: this.search() });
  }

  private loadRollCall(): void {
    this.rollCallSub?.unsubscribe();
    this.rollCall.set(null);
    if (!this.attendanceAllowed) return;
    this.rollCallSub = this.attendanceApi
      .rollCall({ date: this.today, warehouseId: this.warehouseFilter() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      // A failed roll call leaves the tiles and badges at the unknown dash, as mobile.
      .subscribe({ next: (dto) => this.rollCall.set(dto), error: () => this.rollCall.set(null) });
  }

  pickStatus(filter: StaffAccountStatusFilter): void {
    if (filter === this.statusFilter()) return;
    this.statusFilter.set(filter);
    this.loadStaff();
  }

  onSearch(value: string): void {
    this.searchInput.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => {
      const next = value.trim();
      if (next === this.search()) return;
      this.search.set(next);
      this.loadStaff();
    }, SEARCH_DEBOUNCE_MS);
  }

  pickWarehouse(value: string): void {
    this.selectedWarehouseId.set(value === '' ? undefined : value);
    this.loadStaff();
    this.loadRollCall();
  }

  addStaff(): void {
    // Mobile StaffFlow onAddStaff: Create account with a login role, else Add Staff (edit, no id).
    this.nav.go(addStaffTarget(this.can));
  }

  open(row: RosterRowView): void {
    if (row.kind === 'staff') this.nav.go('detail', { id: row.id, name: row.name });
    else this.nav.openAdminAccount(row.id);
  }

  statusFilterLabel(filter: StaffAccountStatusFilter): string {
    return filter === 'All' ? st('staff.filter.all') : staffStatusLabel(filter);
  }

  kpi(value: number | undefined): string {
    return value === undefined ? st('staff.kpi.unknown') : String(value);
  }

  trackRow(_: number, row: RosterRowView): string {
    return row.key;
  }
}
