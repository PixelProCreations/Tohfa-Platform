/**
 * Attendance overview (`/workforce?view=attendance[&filter=]`): one day's roll call, the Super Admin
 * mobile AttendanceScreen (M14-S03), live from GET /admin/staff-attendance/roll-call
 * (admin.staff.attendance.view).
 *
 * - The day starts at today's Asia/Kolkata date from the real clock; the arrows and the date field
 *   move it, never past today (BR-84f).
 * - With warehouse.all.view the warehouse selector narrows the roll call (GET /warehouses names it).
 * - KPI tiles are the roll call's exact counts: Present, and Absent = absent + leave (owner decision,
 *   "On leave" is shown as Absent). Chips All / Present / Absent, and a search box, as mobile.
 * - "Mark N unmarked as Present" (admin.staff.attendance.mark; a past day also needs .correct,
 *   BR-84q) sends PUT /dates/{date} in chunks of at most 200, never overwriting a recorded mark.
 * - A row opens Attendance Detail. Its status button opens Attendance Correction for a Super Admin
 *   (mobile StaffFlow passes the role) and the detail for everyone else.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import type { RollCallDto } from './workforce-attendance.api';
import { clampToToday, formatIsoDate, shiftIsoDate } from './workforce-attendance.dates';
import {
  DASHBOARD_FILTERS,
  absentTotal,
  attendanceErrorMessage,
  attendanceFilterLabel,
  attendanceStatusBadge,
  attendanceStatusLabel,
  bulkPresentChunks,
  canMarkAttendanceOn,
  dashboardStatusOf,
  filterRollCall,
  makeWarehouseNameOf,
  parseAttendanceQuery,
  rollCallRowTarget,
  scopeDateLabel,
  toRollCallRows,
  type AttendanceFilter,
  type RollCallRow,
} from './workforce-attendance.logic';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import { at } from './workforce-attendance.strings';
import { STAFF_CODES, istToday, workforceInitials } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-attendance-overview',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-attendance.css'],
  template: `
    <header class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">fact_check</span>
        </span>
        <div>
          <h1 class="wf-title">{{ at('staff.attendance.title') }}</h1>
          <p class="wf-page-sub">{{ dateLabel() }}</p>
        </div>
      </div>
      <div class="wf-actions">
        <button type="button" class="btn btn-outline" [attr.aria-label]="at('staff.attendance.refresh')" (click)="load()">
          <span class="material-symbols-outlined" aria-hidden="true">refresh</span>
        </button>
        <button type="button" class="btn btn-outline" (click)="nav.go('history')">
          <span class="material-symbols-outlined" aria-hidden="true">history</span>
          {{ at('staff.history.title') }}
        </button>
        <button type="button" class="btn btn-outline" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ w['workforce.back'] }}
        </button>
      </div>
    </header>

    <div class="wf-kpi-grid cols-2">
      <div class="wf-kpi-card tone-ok">
        <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">how_to_reg</span></span>
        <div>
          <p class="wf-kpi-val">{{ kpi(summary()?.present) }}</p>
          <p class="wf-kpi-lbl">{{ at('staff.kpi.present') }}</p>
        </div>
      </div>
      <div class="wf-kpi-card tone-err">
        <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">person_off</span></span>
        <div>
          <p class="wf-kpi-val">{{ kpi(absent()) }}</p>
          <p class="wf-kpi-lbl">{{ at('staff.kpi.absent') }}</p>
        </div>
      </div>
    </div>

    <section class="wf-toolbar-card">
      <div class="at-date-picker">
        <button type="button" class="btn btn-outline btn-sm" [attr.aria-label]="at('staff.date.previous')" (click)="changeDate(shift(-1))">
          <span class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
        </button>
        <input
          class="input at-date-input"
          type="date"
          [attr.aria-label]="at('staff.date.select')"
          [max]="today"
          [value]="date()"
          (change)="pickDate($any($event.target).value)"
        />
        <button
          type="button"
          class="btn btn-outline btn-sm"
          [attr.aria-label]="at('staff.date.next')"
          [disabled]="date() >= today"
          (click)="changeDate(shift(1))"
        >
          <span class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
        </button>
      </div>

      <label *ngIf="showWarehousePicker" class="at-day-nav">
        <span class="label">{{ at('staff.filters.warehouse') }}</span>
        <select class="select wf-filter-select" [value]="warehouseId() ?? ''" (change)="pickWarehouse($any($event.target).value)">
          <option value="">{{ at('staff.scope.all') }}</option>
          <option *ngFor="let wh of warehouses()" [value]="wh.id">{{ wh.name }}</option>
        </select>
      </label>

      <div class="at-chips" role="tablist">
        <button
          *ngFor="let f of filters"
          type="button"
          role="tab"
          class="at-chip"
          [class.active]="filter() === f"
          [attr.aria-selected]="filter() === f"
          (click)="filter.set(f)"
        >
          {{ filterLabel(f) }}
        </button>
      </div>

      <div class="wf-search-box">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input
          class="input"
          type="search"
          [attr.aria-label]="at('staff.attendance.searchPlaceholder')"
          [placeholder]="at('staff.attendance.searchPlaceholder')"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          autocomplete="off"
        />
      </div>

      <button *ngIf="showBulk()" type="button" class="btn btn-primary" [disabled]="bulkPending()" (click)="markBulk()">
        <span class="material-symbols-outlined" aria-hidden="true">done_all</span>
        {{ at('staff.attendance.bulkPresent', { count: summary()?.notMarked ?? 0 }) }}
      </button>
    </section>

    <p *ngIf="bulkError() !== null" class="wf-error" role="alert">{{ bulkError() }}</p>
    <p *ngIf="bulkDone() !== null" class="note ok at-done-banner" role="status">{{ at('staff.attendance.bulkDone', { count: bulkDone() ?? 0 }) }}</p>

    <section class="wf-panel">
      <div class="wf-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">groups</span>
          {{ at('staff.attendance.title') }}
        </h2>
        <span class="badge badge-muted">{{ visible().length }}</span>
      </div>

      <div *ngIf="loading() || error() !== null || rows().length === 0 || (rows().length > 0 && visible().length === 0)" class="wf-panel-body">
        <tohfa-customer-state *ngIf="loading()" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="!loading() && error() !== null" kind="error" [message]="error()" (retry)="load()"></tohfa-customer-state>
        <ng-container *ngIf="!loading() && error() === null">
          <tohfa-customer-state
            *ngIf="rows().length === 0"
            kind="empty"
            icon="groups"
            [title]="at('staff.attendance.empty.title')"
            [subtitle]="at('staff.attendance.empty.subtitle')"
          ></tohfa-customer-state>
          <tohfa-customer-state
            *ngIf="rows().length > 0 && visible().length === 0"
            kind="empty"
            icon="filter_alt_off"
            [title]="at('staff.attendance.noMatch.title')"
            [subtitle]="at('staff.attendance.noMatch.subtitle', { date: formatDate(date()) })"
          ></tohfa-customer-state>
        </ng-container>
      </div>

      <div *ngIf="!loading() && error() === null && visible().length > 0" class="wf-panel-flush">
        <div class="wf-table-card">
          <table class="wf-table">
            <thead>
              <tr>
                <th>{{ at('staff.field.employee') }}</th>
                <th>{{ at('staff.field.status') }}</th>
                <th aria-hidden="true"></th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let row of visible(); trackBy: trackRow" class="wf-clickable" (click)="openDetail(row)">
                <td>
                  <div class="wf-avatar-cell">
                    <span class="wf-avatar" aria-hidden="true">{{ initials(row.name) }}</span>
                    <div>
                      <span class="name">{{ row.name }}</span>
                      <span class="at-sub">{{ rowMeta(row) }}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <button
                    type="button"
                    class="at-status-btn"
                    [attr.aria-label]="at('staff.attendance.updateA11y', { name: row.name })"
                    (click)="$event.stopPropagation(); openUpdate(row)"
                  >
                    <span class="badge" [ngClass]="badge(row)">{{ label(row) }}</span>
                    <span class="material-symbols-outlined" aria-hidden="true">expand_more</span>
                  </button>
                  <span *ngIf="row.checkInText !== null" class="at-sub">{{ at('staff.attendance.checkedInAt', { time: row.checkInText }) }}</span>
                </td>
                <td class="wf-row-arrow" aria-hidden="true">
                  <span class="material-symbols-outlined">chevron_right</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `,
})
export class AttendanceOverviewComponent {
  readonly nav = inject(WorkforceNav);
  private readonly api = inject(WorkforceAttendanceService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly at = at;
  readonly w = WORKFORCE_STRINGS;
  readonly initials = workforceInitials;
  readonly filters = DASHBOARD_FILTERS;
  readonly today = istToday(new Date());
  private readonly can = (code: string) => this.rbac.can(code);
  /** Mobile: the selector shows for the all-warehouse scope with the warehouse master list. */
  readonly showWarehousePicker = this.rbac.can(STAFF_CODES.warehouseList);

  readonly date = signal(this.today);
  readonly filter = signal<AttendanceFilter>('All');
  readonly query = signal('');
  readonly warehouseId = signal<string | undefined>(undefined);
  readonly warehouses = signal<WarehouseDto[]>([]);
  private readonly dto = signal<RollCallDto | null>(null);
  readonly loading = signal(true);
  private readonly loadErr = signal<unknown>(null);
  readonly error = computed(() => (this.loadErr() === null ? null : attendanceErrorMessage(this.loadErr())));
  readonly bulkPending = signal(false);
  private readonly bulkErr = signal<unknown>(null);
  readonly bulkError = computed(() => (this.bulkErr() === null ? null : attendanceErrorMessage(this.bulkErr())));
  readonly bulkDone = signal<number | null>(null);
  private request?: Subscription | undefined;

  private readonly nameOf = computed(() => makeWarehouseNameOf(this.warehouses()));
  readonly rows = computed(() => {
    const dto = this.dto();
    return dto === null ? [] : toRollCallRows(dto, this.nameOf(), new Date());
  });
  readonly summary = computed(() => this.dto()?.summary);
  readonly absent = computed(() => absentTotal(this.summary()));
  readonly visible = computed(() => filterRollCall(this.rows(), this.filter(), this.query()));
  private readonly chunks = computed(() => bulkPresentChunks(this.rows()));
  readonly showBulk = computed(() => canMarkAttendanceOn(this.date(), this.today, this.can) && this.chunks().length > 0);
  readonly dateLabel = computed(() => {
    const id = this.warehouseId();
    const scope = !this.showWarehousePicker ? '' : id === undefined ? at('staff.scope.all') : this.nameOf()(id);
    return scopeDateLabel(scope, this.date());
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.filter.set(parseAttendanceQuery((key) => params.get(key), this.today).filter);
    });
    if (this.showWarehousePicker) {
      this.api
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (list) => this.warehouses.set(list), error: () => undefined });
    }
    this.load();
  }

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.loadErr.set(null);
    this.request = this.api
      .rollCall({ date: this.date(), warehouseId: this.warehouseId() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.dto.set(dto);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.dto.set(null);
          this.loadErr.set(err);
          this.loading.set(false);
        },
      });
  }

  shift(days: number): string {
    return shiftIsoDate(this.date(), days);
  }

  changeDate(next: string): void {
    const day = clampToToday(next, this.today);
    if (day === this.date()) return;
    this.date.set(day);
    this.bulkDone.set(null);
    this.bulkErr.set(null);
    this.load();
  }

  pickDate(value: string): void {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) this.changeDate(value);
  }

  pickWarehouse(value: string): void {
    this.warehouseId.set(value === '' ? undefined : value);
    this.load();
  }

  markBulk(): void {
    const chunks = this.chunks();
    if (chunks.length === 0 || this.bulkPending()) return;
    this.bulkPending.set(true);
    this.bulkErr.set(null);
    this.api
      .markBulk(this.date(), chunks)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.bulkPending.set(false);
          this.bulkDone.set(created);
          this.load();
        },
        error: (err: unknown) => {
          this.bulkPending.set(false);
          this.bulkErr.set(err);
          // A chunk before the failing one may have landed: show what the server holds now.
          this.load();
        },
      });
  }

  openDetail(row: RollCallRow): void {
    this.nav.go('attendance-detail', { staffId: row.staffId, date: this.date(), name: row.name });
  }

  openUpdate(row: RollCallRow): void {
    const isSuperAdmin = this.rbac.activeRoles().includes('SUPER_ADMIN');
    this.nav.go(rollCallRowTarget(isSuperAdmin, this.can), { staffId: row.staffId, date: this.date(), name: row.name });
  }

  kpi(value: number | undefined): string {
    return value === undefined ? at('staff.kpi.unknown') : String(value);
  }

  filterLabel(f: AttendanceFilter): string {
    return attendanceFilterLabel(f);
  }

  formatDate(date: string): string {
    return formatIsoDate(date);
  }

  /** BR-84r: a limited roll call carries no warehouse; the designation stands alone then. */
  rowMeta(row: RollCallRow): string {
    return this.showWarehousePicker && row.warehouseName !== undefined
      ? at('staff.attendance.rowMeta', { designation: row.designation, warehouse: row.warehouseName })
      : row.designation;
  }

  label(row: RollCallRow): string {
    return attendanceStatusLabel(dashboardStatusOf(row.status));
  }

  badge(row: RollCallRow): string {
    return attendanceStatusBadge(dashboardStatusOf(row.status));
  }

  trackRow(_: number, row: RollCallRow): string {
    return row.staffId;
  }
}
