/**
 * Staff Directory (`/workforce?view=list`): the Super Admin mobile StaffListScreen, with its filter
 * sheet as an inline panel (web: larger tables with inline filters).
 *
 * - ONE merged, name-ordered list of floor staff (GET /v1/admin/warehouse-staff, server filtered by
 *   status, warehouse and `q`, cursor paged, "Load more floor staff") and admin accounts
 *   (GET /v1/admin/accounts, walked automatically up to the cap, then "Load more admin accounts").
 *   Each source is requested only when staffAccountSources(can) allows it; a missing one shows its
 *   notice. Search, status and type also filter the admin rows on the client (mergeStaffAccounts).
 * - Filters exactly as mobile: Role (type: Floor staff or one admin role; no Driver), Status
 *   (All / Active / Inactive) and Warehouse (only with the warehouse list and no bound warehouse).
 *   A picked warehouse drops the admin rows (an admin account has no warehouse binding).
 * - A floor staff row opens Staff Detail; an admin row the Admin Accounts module's detail.
 *   BR-84r: a limited floor staff row shows no status badge, no code and no phone.
 * - Today's Attendance per row is a dash, as mobile (the list read carries no attendance).
 * - "Create Account" only when a login may be created (mobile StaffFlow onCreateAccount) and the
 *   create view opens (canOpenCreateStaffAccount).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { WorkforceNotAvailableComponent } from './workforce-not-available.component';
import {
  STAFF_ACCOUNT_STATUS_FILTERS,
  STAFF_ACCOUNT_TYPE_FILTERS,
  isFloorStaffOnly,
  mergeStaffAccounts,
  mergedViewState,
  sourceCount,
  sourceNotices,
  staffAccountStatusLabelKey,
  staffAccountTypeLabelKey,
  staffCountsKey,
  type StaffAccountStatusFilter,
  type StaffAccountTypeFilter,
} from './workforce-staff-merge.logic';
import { StaffRoster, rosterRowView, type RosterRowView } from './workforce-staff-roster';
import { canCreateAdminLogin, isStaffWarehouseLocked, staffWarehouseFilter } from './workforce-staff.logic';
import { st } from './workforce-staff.strings';
import { canOpenCreateStaffAccount, workforceInitials } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

/** Wait this long after the last keystroke before searching (UI pacing, not a business rule). */
const SEARCH_DEBOUNCE_MS = 350;
const ALL_WAREHOUSES = 'ALL';

@Component({
  selector: 'tohfa-workforce-staff-list',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, WorkforceNotAvailableComponent],
  providers: [StaffRoster],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-staff-roster.css'],
  template: `
    <tohfa-wf-not-available *ngIf="view() === 'denied'" [message]="st('staffAccounts.denied')"></tohfa-wf-not-available>

    <ng-container *ngIf="view() !== 'denied'">
      <header class="wf-page-header">
        <div class="wf-title-wrap">
          <span class="wf-title-chip" aria-hidden="true">
            <span class="material-symbols-outlined">badge</span>
          </span>
          <div>
            <h1 class="wf-title">{{ st('staffList.title') }}</h1>
            <p class="wf-page-sub">{{ st('staffAccounts.count', { count: merged().length }) }}</p>
          </div>
        </div>
        <div class="wf-actions">
          <button *ngIf="canCreate" type="button" class="btn btn-primary" (click)="nav.go('create')">
            <span class="material-symbols-outlined" aria-hidden="true">person_add</span>
            {{ st('staffList.createAccount') }}
          </button>
          <button type="button" class="btn btn-outline" (click)="nav.back()">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            {{ w['workforce.back'] }}
          </button>
        </div>
      </header>

      <section class="wf-panel" [attr.aria-label]="st('staffList.filterA11y')">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">tune</span>
            {{ st('staffList.filter.title') }}
          </h2>
          <button *ngIf="hasActiveFilters()" type="button" class="link-btn" (click)="clearFilters()">
            {{ st('staffList.filter.clearAll') }}
          </button>
        </div>
        <div class="wf-panel-body">
          <div class="sr-filter-row">
            <div class="field">
              <label class="label" for="wf-list-search">{{ st('staff.list.title') }}</label>
              <div class="wf-search-box">
                <span class="material-symbols-outlined" aria-hidden="true">search</span>
                <input
                  id="wf-list-search"
                  class="input"
                  type="search"
                  autocomplete="off"
                  [attr.aria-label]="st('staffList.searchPlaceholder')"
                  [placeholder]="st('staffList.searchPlaceholder')"
                  [value]="searchInput()"
                  (input)="onSearch($any($event.target).value)"
                />
              </div>
            </div>

            <div class="field">
              <label class="label" for="wf-list-role">{{ st('staffList.filter.role') }}</label>
              <select
                id="wf-list-role"
                class="select"
                [value]="typeFilter()"
                (change)="typeFilter.set($any($event.target).value)"
              >
                <option *ngFor="let t of typeFilters" [value]="t">{{ st(typeLabelKey(t)) }}</option>
              </select>
            </div>

            <div class="field">
              <label class="label" for="wf-list-status">{{ st('staffList.filter.status') }}</label>
              <select
                id="wf-list-status"
                class="select"
                [value]="statusFilter()"
                (change)="pickStatus($any($event.target).value)"
              >
                <option *ngFor="let f of statusFilters" [value]="f">{{ st(statusLabelKey(f)) }}</option>
              </select>
            </div>

            <div *ngIf="showWarehouseFilter()" class="field">
              <label class="label" for="wf-list-warehouse">{{ st('staffList.filter.warehouse') }}</label>
              <select
                id="wf-list-warehouse"
                class="select"
                [value]="warehouseFilter()"
                (change)="pickWarehouse($any($event.target).value)"
              >
                <option [value]="allWarehouses">{{ st('staffList.filter.allWarehouses') }}</option>
                <option *ngFor="let wh of roster.warehouses()" [value]="wh.id">{{ wh.name }}</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      <section class="wf-panel">
        <div class="wf-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            {{ st('staffList.title') }}
          </h2>
          <span class="badge badge-muted">{{ countsLine() }}</span>
        </div>
        <div class="wf-panel-body" *ngIf="notices().length > 0 || view() !== 'ready'">
          <div *ngFor="let n of notices()" class="sr-notice" role="status">
            <span>{{ st(n.key) }}</span>
            <button *ngIf="n.reason === 'failed'" type="button" class="btn btn-outline btn-sm" (click)="roster.retrySource(n.source)">
              {{ st('staffAccounts.notice.retry') }}
            </button>
          </div>

          <tohfa-customer-state *ngIf="view() === 'loading'" kind="loading" [title]="st('staffList.loading')"></tohfa-customer-state>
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
        </div>

        <ng-container *ngIf="view() === 'ready'">
          <div class="wf-panel-flush">
            <div class="wf-table-card">
              <table class="wf-table">
                <thead>
                  <tr>
                    <th>{{ st('web.staff.col.name') }}</th>
                    <th>{{ st('web.staff.col.details') }}</th>
                    <th>{{ st('web.staff.col.type') }}</th>
                    <th>{{ st('web.staff.col.status') }}</th>
                    <th>{{ st('staffList.todayAttendance') }}</th>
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
                        <span>{{ row.name }}</span>
                      </div>
                    </td>
                    <td>{{ row.meta }}</td>
                    <td><span class="badge badge-info">{{ row.typeLabel }}</span></td>
                    <td>
                      <span *ngIf="row.statusLabel !== null" class="badge" [ngClass]="row.statusClass">{{ row.statusLabel }}</span>
                    </td>
                    <td>{{ row.kind === 'staff' ? w['staff.common.none'] : '' }}</td>
                    <td class="wf-row-arrow" aria-hidden="true">
                      <span class="material-symbols-outlined">chevron_right</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </ng-container>
      </section>

      <div *ngIf="view() === 'ready' && ((roster.sources.staff && roster.staffHasMore()) || roster.showLoadMoreAdmins())" class="wf-footer-bar">
        <button
          *ngIf="roster.sources.staff && roster.staffHasMore()"
          type="button"
          class="btn btn-outline"
          [disabled]="roster.staffPaging()"
          (click)="roster.loadMoreStaff()"
        >
          {{ st('staffAccounts.loadMoreStaff') }}
        </button>
        <button
          *ngIf="roster.showLoadMoreAdmins()"
          type="button"
          class="btn btn-outline"
          [disabled]="roster.adminPaging()"
          (click)="roster.loadMoreAdmins()"
        >
          {{ st('staffAccounts.loadMoreAdmins') }}
        </button>
      </div>
    </ng-container>
  `,
})
export class WorkforceStaffListComponent {
  readonly nav = inject(WorkforceNav);
  readonly roster = inject(StaffRoster);
  private readonly destroyRef = inject(DestroyRef);

  readonly st = st;
  readonly w = WORKFORCE_STRINGS;
  readonly initials = workforceInitials;
  readonly typeFilters = STAFF_ACCOUNT_TYPE_FILTERS;
  readonly statusFilters = STAFF_ACCOUNT_STATUS_FILTERS;
  readonly typeLabelKey = staffAccountTypeLabelKey;
  readonly statusLabelKey = staffAccountStatusLabelKey;
  readonly allWarehouses = ALL_WAREHOUSES;
  private readonly can = this.roster.can;
  private readonly scope = this.roster.scope;

  /** A scope bound to one warehouse (a Sub, BR-84; or an assigned Main) is locked to it: no warehouse filter. */
  readonly isLocked = isStaffWarehouseLocked(this.scope);
  readonly canCreate = canCreateAdminLogin(this.can) && canOpenCreateStaffAccount(this.can);

  readonly searchInput = signal('');
  private readonly search = signal('');
  readonly typeFilter = signal<StaffAccountTypeFilter>('ALL');
  readonly statusFilter = signal<StaffAccountStatusFilter>('All');
  readonly warehouseFilter = signal<string>(ALL_WAREHOUSES);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  readonly showWarehouseFilter = computed(() => !this.isLocked && this.roster.warehouses().length > 0);
  readonly hasActiveFilters = computed(
    () => this.typeFilter() !== 'ALL' || this.statusFilter() !== 'All' || (!this.isLocked && this.warehouseFilter() !== ALL_WAREHOUSES),
  );
  private readonly pickedWarehouseId = computed(() =>
    !this.isLocked && this.warehouseFilter() !== ALL_WAREHOUSES ? this.warehouseFilter() : undefined,
  );

  readonly merged = computed(() =>
    mergeStaffAccounts({
      staff: this.roster.staffItems(),
      admins: this.roster.adminItems(),
      filters: { q: this.search(), status: this.statusFilter(), type: this.typeFilter(), warehouseId: this.pickedWarehouseId() },
      labelOf: (key) => st(key),
    }),
  );
  readonly rows = computed<RosterRowView[]>(() => this.merged().map((row) => rosterRowView(row, !this.isLocked)));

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
  readonly countsLine = computed(() =>
    st(staffCountsKey(this.roster.sources), {
      staff: this.count(
        sourceCount({ loaded: this.roster.staffItems().length, hasMore: this.roster.staffHasMore(), serverTotal: undefined, ...this.staffState() }),
      ),
      admins: this.count(
        sourceCount({
          loaded: this.roster.adminItems().length,
          hasMore: this.roster.adminHasMore(),
          serverTotal: this.roster.adminTotal(),
          ...this.adminState(),
        }),
      ),
    }),
  );

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.searchTimer));
    if (!this.roster.sources.staff && !this.roster.sources.admins) return;
    if (!this.isLocked) this.roster.loadWarehouses();
    this.loadStaff();
    this.roster.loadAdmins();
  }

  private loadStaff(): void {
    if (!this.roster.sources.staff) return;
    const status = this.statusFilter();
    this.roster.loadStaff({
      warehouseId: staffWarehouseFilter(this.scope, this.pickedWarehouseId()),
      status: status === 'All' ? undefined : status,
      q: this.search(),
    });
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

  pickStatus(filter: StaffAccountStatusFilter): void {
    if (filter === this.statusFilter()) return;
    this.statusFilter.set(filter);
    this.loadStaff();
  }

  pickWarehouse(id: string): void {
    if (id === this.warehouseFilter()) return;
    this.warehouseFilter.set(id);
    this.loadStaff();
  }

  clearFilters(): void {
    const reload = this.statusFilter() !== 'All' || this.warehouseFilter() !== ALL_WAREHOUSES;
    this.typeFilter.set('ALL');
    this.statusFilter.set('All');
    this.warehouseFilter.set(ALL_WAREHOUSES);
    if (reload) this.loadStaff();
  }

  open(row: RosterRowView): void {
    if (row.kind === 'staff') this.nav.go('detail', { id: row.id, name: row.name });
    else this.nav.openAdminAccount(row.id);
  }

  private count(n: number | undefined): string {
    return n === undefined ? st('staff.kpi.unknown') : String(n);
  }

  trackRow(_: number, row: RosterRowView): string {
    return row.key;
  }
}
