/**
 * Attendance History (`/workforce?view=history[&staffId=&name=]`), the Super Admin mobile
 * AttendanceHistoryScreen (M14-S03 / M14-05), read-only:
 *   Group by Date   GET /admin/staff-attendance?from&to[&staffId][&warehouseId]   newest day first, cursor paged
 *   Group by Staff  GET /admin/staff-attendance/summary?from&to                   per-member counts (+ KPI totals)
 *   Month sheet     GET /admin/staff-attendance/summary?month&staffId              one member, one month
 *
 * Ranges Today / 7 Days / 30 Days / This Month end at today's IST date; picking From or To makes the
 * range Custom (from <= to, never past today; the span cap is the server's, a 422 shown as the
 * error). Opened from Staff Detail with `staffId` the view is narrowed to that member and the
 * By Staff toggle and warehouse selector are hidden, as on mobile. Search filters the By Staff list
 * only (the dated list has no server search). A By Date row opens Attendance Detail.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import type { WarehouseDto } from '../approvals/approvals.logic';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import type { AttendanceCounts } from './workforce-attendance.api';
import {
  HISTORY_RANGES,
  historyRangeDates,
  historyRangeLabel,
  historySelectionDates,
  withRangeEdge,
  type DateSpan,
  type HistoryRange,
  type HistorySelection,
} from './workforce-attendance.dates';
import { AttendanceMonthSheetComponent } from './attendance-month-sheet.component';
import {
  attendanceErrorMessage,
  attendanceStatusBadge,
  attendanceStatusLabel,
  groupHistoryByDate,
  historyEntryRecord,
  monthSheetTitle,
  monthSummaryParams,
  parseAttendanceQuery,
  toHistoryEntry,
  toMonthTotals,
  toSummaryRows,
  type AttendanceHistoryEntry,
  type StaffAttendanceSummaryRow,
} from './workforce-attendance.logic';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import { at } from './workforce-attendance.strings';
import { STAFF_CODES, istToday, workforceInitials } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

type GroupBy = 'Date' | 'Staff';
const PAGE_LIMIT = 20;

@Component({
  selector: 'tohfa-attendance-history',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, AttendanceMonthSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-attendance.css'],
  template: `
    <header class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">history</span>
        </span>
        <div>
          <h1 class="wf-title">{{ at('staff.history.title') }}</h1>
          <p *ngIf="staffName()" class="wf-page-sub">{{ staffName() }}</p>
        </div>
      </div>
      <div class="wf-actions">
        <button type="button" class="btn btn-outline" (click)="nav.go('attendance', { filter: 'All' })">
          <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
          {{ at('staff.history.todayA11y') }}
        </button>
        <button type="button" class="btn btn-outline" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ w['workforce.back'] }}
        </button>
      </div>
    </header>

    <section class="wf-toolbar-card">
      <div class="at-chips" role="tablist">
        <button
          *ngFor="let r of ranges"
          type="button"
          role="tab"
          class="at-chip"
          [class.active]="selection() === r"
          [attr.aria-selected]="selection() === r"
          (click)="pickRange(r)"
        >
          {{ rangeLabel(r) }}
        </button>
      </div>

      <label class="at-day-nav">
        <span class="label">{{ at('staff.history.from') }}</span>
        <input class="input at-date-input" type="date" [attr.aria-label]="at('staff.history.pickFrom')" [max]="today" [value]="dates().from" (change)="pickEdge('from', $any($event.target).value)" />
      </label>

      <label class="at-day-nav">
        <span class="label">{{ at('staff.history.to') }}</span>
        <input class="input at-date-input" type="date" [attr.aria-label]="at('staff.history.pickTo')" [max]="today" [value]="dates().to" (change)="pickEdge('to', $any($event.target).value)" />
      </label>

      <label *ngIf="showWarehousePicker()" class="at-day-nav">
        <span class="label">{{ at('staff.filters.warehouse') }}</span>
        <select class="select wf-filter-select" [value]="warehouseId() ?? ''" (change)="pickWarehouse($any($event.target).value)">
          <option value="">{{ at('staff.scope.all') }}</option>
          <option *ngFor="let wh of warehouses()" [value]="wh.id">{{ wh.name }}</option>
        </select>
      </label>
    </section>

    <div class="wf-kpi-grid cols-3">
      <div class="wf-kpi-card tone-ok">
        <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">how_to_reg</span></span>
        <div>
          <p class="wf-kpi-val">{{ kpi(totals()?.present) }}</p>
          <p class="wf-kpi-lbl">{{ at('staff.kpi.present') }}</p>
        </div>
      </div>
      <div class="wf-kpi-card tone-err">
        <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">person_off</span></span>
        <div>
          <p class="wf-kpi-val">{{ kpi(totals()?.absent) }}</p>
          <p class="wf-kpi-lbl">{{ at('staff.kpi.absent') }}</p>
        </div>
      </div>
      <div class="wf-kpi-card tone-warn">
        <span class="wf-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">event_busy</span></span>
        <div>
          <p class="wf-kpi-val">{{ kpi(totals()?.leave) }}</p>
          <p class="wf-kpi-lbl">{{ at('staff.kpi.leave') }}</p>
        </div>
      </div>
    </div>

    <div *ngIf="staffId() === undefined" class="tabs" role="tablist">
      <button type="button" role="tab" class="tab" [class.active]="groupBy() === 'Date'" [attr.aria-selected]="groupBy() === 'Date'" (click)="pickGroup('Date')">
        {{ at('staff.history.groupByDate') }}
      </button>
      <button type="button" role="tab" class="tab" [class.active]="groupBy() === 'Staff'" [attr.aria-selected]="groupBy() === 'Staff'" (click)="pickGroup('Staff')">
        {{ at('staff.history.groupByStaff') }}
      </button>
    </div>

    <ng-container *ngIf="byDate(); else byStaff">
      <tohfa-customer-state *ngIf="listLoading() && entries().length === 0" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!listLoading() && listError() !== null && entries().length === 0" kind="error" [message]="listError()" (retry)="loadList(undefined)"></tohfa-customer-state>
      <tohfa-customer-state
        *ngIf="!listLoading() && listError() === null && entries().length === 0"
        kind="empty"
        icon="event_note"
        [title]="at('staff.history.empty')"
      ></tohfa-customer-state>
      <div *ngIf="entries().length > 0" class="at-group-stack">
        <section *ngFor="let group of groups(); trackBy: trackGroup" class="wf-panel">
          <div class="wf-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>{{ group.dateText }}</h2>
            <span class="badge badge-muted">{{ group.entries.length }}</span>
          </div>
          <div class="wf-panel-flush">
            <div class="wf-table-card">
              <table class="wf-table">
                <tbody>
                  <tr *ngFor="let e of group.entries; trackBy: trackEntry" class="wf-clickable" (click)="openEntry(e)">
                    <td>
                      <div class="wf-avatar-cell">
                        <span class="wf-avatar" aria-hidden="true">{{ initials(e.name) }}</span>
                        <div>
                          <span class="name">{{ e.name }}</span>
                          <span class="at-sub">{{ e.designation }}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span class="badge" [ngClass]="badge(e)">{{ label(e) }}</span>
                      <span *ngIf="e.timeRange !== null" class="at-sub">{{ e.timeRange }}</span>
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
      </div>
      <p *ngIf="listError() !== null && entries().length > 0" class="wf-error" role="alert">{{ listError() }}</p>
      <div *ngIf="nextCursor() !== null && entries().length > 0" class="wf-footer-bar">
        <button type="button" class="btn btn-outline" [disabled]="listLoading()" (click)="loadList(nextCursor() ?? undefined)">
          {{ w['staff.common.loadMore'] }}
        </button>
      </div>
    </ng-container>

    <ng-template #byStaff>
      <section class="wf-toolbar-card">
        <div class="wf-search-box">
          <span class="material-symbols-outlined" aria-hidden="true">search</span>
          <input
            class="input"
            type="search"
            [attr.aria-label]="at('staff.history.searchPlaceholder')"
            [placeholder]="at('staff.history.searchPlaceholder')"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            autocomplete="off"
          />
        </div>
      </section>
      <tohfa-customer-state *ngIf="summaryLoading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!summaryLoading() && summaryError() !== null" kind="error" [message]="summaryError()" (retry)="loadSummary()"></tohfa-customer-state>
      <ng-container *ngIf="!summaryLoading() && summaryError() === null">
        <tohfa-customer-state *ngIf="staffRows().length === 0" kind="empty" icon="event_note" [title]="at('staff.history.empty')"></tohfa-customer-state>
        <section *ngIf="staffRows().length > 0" class="wf-panel">
          <div class="wf-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">groups</span>{{ at('staff.history.groupByStaff') }}</h2>
            <span class="badge badge-muted">{{ staffRows().length }}</span>
          </div>
          <div class="wf-panel-flush">
            <div class="wf-table-card">
              <table class="wf-table">
                <tbody>
                  <tr *ngFor="let r of staffRows(); trackBy: trackStaff" class="wf-clickable" (click)="openMonth(r)">
                    <td>
                      <div class="wf-avatar-cell">
                        <span class="wf-avatar" aria-hidden="true">{{ initials(r.name) }}</span>
                        <div>
                          <span class="name">{{ r.name }}</span>
                          <span class="at-sub">{{ at('staff.history.staffCounts', { present: r.present, absent: r.absent, leave: r.leave }) }}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span class="badge badge-info">{{ at('staff.history.marked', { count: r.marked }) }}</span>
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
      </ng-container>
    </ng-template>

    <tohfa-attendance-month-sheet
      *ngIf="monthStaff() !== null"
      [title]="monthTitle()"
      [totals]="monthTotals()"
      [loading]="monthLoading()"
      [error]="monthError()"
      (retry)="loadMonth()"
      (close)="monthStaff.set(null)"
    ></tohfa-attendance-month-sheet>
  `,
})
export class AttendanceHistoryComponent {
  readonly nav = inject(WorkforceNav);
  private readonly api = inject(WorkforceAttendanceService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly at = at;
  readonly w = WORKFORCE_STRINGS;
  readonly initials = workforceInitials;
  readonly ranges = HISTORY_RANGES;
  readonly today = istToday(new Date());
  private readonly canListWarehouses = this.rbac.can(STAFF_CODES.warehouseList);

  readonly staffId = signal<string | undefined>(undefined);
  readonly staffName = signal<string | undefined>(undefined);
  readonly selection = signal<HistorySelection>('This Month');
  private readonly custom = signal<DateSpan>(historyRangeDates('This Month', this.today));
  readonly groupBy = signal<GroupBy>('Date');
  readonly query = signal('');
  readonly warehouseId = signal<string | undefined>(undefined);
  readonly warehouses = signal<WarehouseDto[]>([]);

  readonly entries = signal<AttendanceHistoryEntry[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly listLoading = signal(false);
  private readonly listErr = signal<unknown>(null);
  readonly listError = computed(() => (this.listErr() === null ? null : attendanceErrorMessage(this.listErr())));

  readonly totals = signal<AttendanceCounts | undefined>(undefined);
  private readonly summaryRows = signal<StaffAttendanceSummaryRow[]>([]);
  readonly summaryLoading = signal(false);
  private readonly summaryErr = signal<unknown>(null);
  readonly summaryError = computed(() => (this.summaryErr() === null ? null : attendanceErrorMessage(this.summaryErr())));

  readonly monthStaff = signal<{ staffId: string; name: string } | null>(null);
  private readonly monthCounts = signal<AttendanceCounts | undefined>(undefined);
  readonly monthLoading = signal(false);
  private readonly monthErr = signal<unknown>(null);
  readonly monthError = computed(() => (this.monthErr() === null ? null : attendanceErrorMessage(this.monthErr())));

  private listRequest?: Subscription | undefined;
  private summaryRequest?: Subscription | undefined;
  private monthRequest?: Subscription | undefined;

  readonly dates = computed(() => historySelectionDates(this.selection(), this.custom(), this.today));
  readonly byDate = computed(() => this.groupBy() === 'Date' || this.staffId() !== undefined);
  readonly showWarehousePicker = computed(() => this.canListWarehouses && this.staffId() === undefined);
  readonly groups = computed(() => groupHistoryByDate(this.entries()));
  readonly staffRows = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.summaryRows().filter((r) => q === '' || r.name.toLowerCase().includes(q) || r.designation.toLowerCase().includes(q));
  });
  readonly monthTitle = computed(() => {
    const m = this.monthStaff();
    return m === null ? '' : monthSheetTitle(this.dates().to, m.name);
  });
  readonly monthTotals = computed(() => toMonthTotals(this.monthCounts()));

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const q = parseAttendanceQuery((key) => params.get(key), this.today);
      this.staffName.set(q.name);
      if (q.staffId === this.staffId() && (this.listRequest !== undefined || this.summaryRequest !== undefined)) return;
      this.staffId.set(q.staffId);
      if (q.staffId !== undefined) this.warehouseId.set(undefined);
      this.reload();
    });
    if (this.canListWarehouses) {
      this.api
        .warehouses()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (list) => this.warehouses.set(list), error: () => undefined });
    }
  }

  private params(): { staffId?: string | undefined; warehouseId?: string | undefined; from: string; to: string } {
    const d = this.dates();
    return { staffId: this.staffId(), warehouseId: this.warehouseId(), from: d.from, to: d.to };
  }

  private reload(): void {
    this.loadSummary();
    if (this.byDate()) this.loadList(undefined);
  }

  loadList(cursor: string | undefined): void {
    const reset = cursor === undefined;
    this.listRequest?.unsubscribe();
    if (reset) {
      this.entries.set([]);
      this.nextCursor.set(null);
    }
    this.listLoading.set(true);
    this.listErr.set(null);
    this.listRequest = this.api
      .list({ ...this.params(), cursor, limit: PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const now = new Date();
          const page = dto.items.map((item) => toHistoryEntry(item, now));
          this.entries.set(reset ? page : [...this.entries(), ...page]);
          this.nextCursor.set(dto.page.hasMore ? dto.page.nextCursor : null);
          this.listLoading.set(false);
        },
        error: (err: unknown) => {
          this.listErr.set(err);
          this.listLoading.set(false);
        },
      });
  }

  loadSummary(): void {
    this.summaryRequest?.unsubscribe();
    this.summaryLoading.set(true);
    this.summaryErr.set(null);
    this.totals.set(undefined);
    this.summaryRequest = this.api
      .summary(this.params())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.totals.set(dto.totals);
          this.summaryRows.set(toSummaryRows(dto));
          this.summaryLoading.set(false);
        },
        error: (err: unknown) => {
          this.summaryRows.set([]);
          this.summaryErr.set(err);
          this.summaryLoading.set(false);
        },
      });
  }

  loadMonth(): void {
    const m = this.monthStaff();
    this.monthRequest?.unsubscribe();
    if (m === null) return;
    this.monthLoading.set(true);
    this.monthErr.set(null);
    this.monthCounts.set(undefined);
    this.monthRequest = this.api
      .summary(monthSummaryParams(m.staffId, this.dates().to))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.monthCounts.set(dto.totals);
          this.monthLoading.set(false);
        },
        error: (err: unknown) => {
          this.monthErr.set(err);
          this.monthLoading.set(false);
        },
      });
  }

  pickRange(range: HistoryRange): void {
    if (this.selection() === range) return;
    this.selection.set(range);
    this.reload();
  }

  pickEdge(edge: 'from' | 'to', value: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    this.custom.set(withRangeEdge(this.dates(), edge, value, this.today));
    this.selection.set('Custom');
    this.reload();
  }

  pickWarehouse(value: string): void {
    this.warehouseId.set(value === '' ? undefined : value);
    this.reload();
  }

  pickGroup(group: GroupBy): void {
    if (this.groupBy() === group) return;
    this.groupBy.set(group);
    if (group === 'Date') this.loadList(undefined);
  }

  openEntry(entry: AttendanceHistoryEntry): void {
    const ref = historyEntryRecord(entry);
    this.nav.go('attendance-detail', { staffId: ref.staffId, date: ref.date, name: ref.name });
  }

  openMonth(row: StaffAttendanceSummaryRow): void {
    this.monthStaff.set({ staffId: row.staffId, name: row.name });
    this.loadMonth();
  }

  kpi(value: number | undefined): string {
    return value === undefined ? at('staff.kpi.unknown') : String(value);
  }

  rangeLabel(range: HistoryRange): string {
    return historyRangeLabel(range);
  }

  label(e: AttendanceHistoryEntry): string {
    return attendanceStatusLabel(e.status);
  }

  badge(e: AttendanceHistoryEntry): string {
    return attendanceStatusBadge(e.status);
  }

  trackGroup(_: number, g: { date: string }): string {
    return g.date;
  }

  trackEntry(_: number, e: AttendanceHistoryEntry): string {
    return e.id;
  }

  trackStaff(_: number, r: StaffAttendanceSummaryRow): string {
    return r.staffId;
  }
}
