/**
 * Attendance Detail (`/workforce?view=attendance-detail&staffId=&date=[&name=]`): one staff member's
 * attendance on one day, the Super Admin mobile AttendanceDetailScreen, live:
 *   GET /admin/staff-attendance?staffId&from=date&to=date&limit=1   the day's row (none = not marked)
 *   GET /admin/staff-attendance/staff/{id}/{date}/history           its change history (only once a row exists)
 *   PUT /admin/staff-attendance/staff/{id}/{date}                   mark (admin.staff.attendance.mark)
 *
 * What is offered comes from attendanceActionsFor (BR-84q / BR-84t): status buttons, Check In / Out
 * Now (today only, real clock), the entry to Attendance Correction (mark + correct), or the read-only
 * hint. A stored LEAVE is shown as Absent (owner decision). Without staffId / date the mobile
 * "No attendance selected" note shows and nothing is requested.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import type { AttendanceRowDto, AttendanceStatusCode, MarkAttendanceBody } from './workforce-attendance.api';
import { formatAdminDate, formatIsoDate } from './workforce-attendance.dates';
import {
  attendanceActionsFor,
  attendanceChangeTitle,
  attendanceErrorMessage,
  attendanceStatusLabel,
  checkInNowBody,
  checkOutNowBody,
  dashboardStatusOf,
  markStatusBody,
  parseAttendanceQuery,
  toAttendanceChanges,
  type AttendanceChange,
} from './workforce-attendance.logic';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import { at } from './workforce-attendance.strings';
import { istToday } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-attendance-detail',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-attendance.css'],
  template: `
    <header class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">event_available</span>
        </span>
        <div>
          <h1 class="wf-title">{{ at('staff.attendanceDetail.title') }}</h1>
          <p *ngIf="name()" class="wf-page-sub">{{ name() }}</p>
        </div>
      </div>
      <div class="wf-actions">
        <button type="button" class="btn btn-outline" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ w['workforce.back'] }}
        </button>
      </div>
    </header>

    <tohfa-customer-state
      *ngIf="staffId() === undefined || date() === undefined"
      kind="empty"
      icon="event_busy"
      [title]="at('staff.attendanceDetail.missing.title')"
      [subtitle]="at('staff.attendanceDetail.missing.subtitle')"
    ></tohfa-customer-state>

    <ng-container *ngIf="staffId() !== undefined && date() !== undefined">
      <tohfa-customer-state *ngIf="loading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!loading() && error() !== null" kind="error" [message]="error()" (retry)="loadDay()"></tohfa-customer-state>

      <div *ngIf="!loading() && error() === null" class="wf-detail-grid">
        <div class="stack">
          <section class="wf-panel">
            <div class="wf-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">badge</span>{{ at('staffAccess.correction.record') }}</h2>
            </div>
            <div class="wf-panel-body">
              <div class="at-grid-2">
                <div>
                  <p class="at-cell-label">{{ at('staff.field.date') }}</p>
                  <p class="at-cell-value">{{ dateText() }}</p>
                </div>
                <div>
                  <p class="at-cell-label">{{ at('staff.field.employee') }}</p>
                  <p class="at-cell-value">{{ name() }}</p>
                </div>
                <div>
                  <p class="at-cell-label">{{ at('staff.field.designation') }}</p>
                  <p class="at-cell-value">{{ designation() }}</p>
                </div>
                <div>
                  <p class="at-cell-label">{{ at('staff.field.status') }}</p>
                  <p class="at-cell-value">{{ statusLabel(shownStatus()) }}</p>
                </div>
                <div>
                  <p class="at-cell-label">{{ at('staff.attendance.checkIn') }}</p>
                  <p class="at-cell-value">{{ timeOf(row()?.checkIn ?? null) }}</p>
                </div>
                <div>
                  <p class="at-cell-label">{{ at('staff.attendance.checkOut') }}</p>
                  <p class="at-cell-value">{{ timeOf(row()?.checkOut ?? null) }}</p>
                </div>
              </div>
              <p *ngIf="row()?.note" class="at-note">{{ at('staff.attendanceDetail.note', { text: row()?.note ?? '' }) }}</p>
            </div>
          </section>

          <section *ngIf="anyAction() || actions().hint !== null" class="wf-panel">
            <div class="wf-panel-head">
              <h2><span class="material-symbols-outlined" aria-hidden="true">edit_calendar</span>{{ markTitle() }}</h2>
            </div>
            <div class="wf-panel-body">
              <ng-container *ngIf="anyAction()">
                <p *ngIf="markError() !== null" class="wf-error" role="alert">{{ markError() }}</p>
                <div *ngIf="actions().statuses.length > 0" class="at-actions">
                  <button
                    *ngFor="let code of actions().statuses"
                    type="button"
                    class="btn"
                    [ngClass]="code === shownStatus() ? 'btn-primary' : 'btn-outline'"
                    [disabled]="pending() || code === shownStatus()"
                    (click)="markStatus(code)"
                  >
                    {{ statusLabel(code) }}
                  </button>
                </div>
                <div class="at-actions">
                  <button *ngIf="actions().checkIn" type="button" class="btn btn-outline" [disabled]="pending()" (click)="checkInNow()">
                    {{ at('staff.attendanceDetail.checkInNow') }}
                  </button>
                  <button *ngIf="canCheckOut()" type="button" class="btn btn-outline" [disabled]="pending()" (click)="checkOutNow()">
                    {{ at('staff.attendanceDetail.checkOutNow') }}
                  </button>
                  <button *ngIf="actions().openCorrection" type="button" class="btn btn-outline" [disabled]="pending()" (click)="openCorrection()">
                    {{ at('staffAccess.correction.title') }}
                  </button>
                </div>
              </ng-container>
              <p *ngIf="actions().hint !== null" class="at-note">{{ hintText() }}</p>
            </div>
          </section>
        </div>

        <section class="wf-panel">
          <div class="wf-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">history</span>{{ at('staff.attendanceDetail.history') }}</h2>
          </div>
          <div class="wf-panel-body">
            <p *ngIf="row() === null" class="muted">{{ at('staff.attendance.status.notMarked') }}</p>
            <ng-container *ngIf="row() !== null">
              <tohfa-customer-state *ngIf="changesLoading()" kind="loading"></tohfa-customer-state>
              <tohfa-customer-state
                *ngIf="!changesLoading() && changesError() !== null"
                kind="error"
                [message]="changesError()"
                [retryable]="false"
              ></tohfa-customer-state>
              <ul *ngIf="!changesLoading() && changesError() === null" class="wf-timeline">
                <li *ngFor="let c of changes(); trackBy: trackChange">
                  <span class="name">{{ changeTitle(c) }}</span>
                  <span class="at-sub">{{ c.whenText }}</span>
                </li>
              </ul>
            </ng-container>
          </div>
        </section>
      </div>
    </ng-container>
  `,
})
export class AttendanceDetailComponent {
  readonly nav = inject(WorkforceNav);
  private readonly api = inject(WorkforceAttendanceService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly at = at;
  readonly w = WORKFORCE_STRINGS;
  private readonly can = (code: string) => this.rbac.can(code);

  readonly staffId = signal<string | undefined>(undefined);
  readonly date = signal<string | undefined>(undefined);
  private readonly paramName = signal<string | undefined>(undefined);
  /** undefined until loaded; null = not marked. */
  readonly row = signal<AttendanceRowDto | null>(null);
  readonly loading = signal(false);
  private readonly loadErr = signal<unknown>(null);
  readonly error = computed(() => (this.loadErr() === null ? null : attendanceErrorMessage(this.loadErr())));
  readonly changes = signal<AttendanceChange[]>([]);
  readonly changesLoading = signal(false);
  private readonly changesErr = signal<unknown>(null);
  readonly changesError = computed(() => (this.changesErr() === null ? null : attendanceErrorMessage(this.changesErr())));
  readonly pending = signal(false);
  private readonly markErr = signal<unknown>(null);
  readonly markError = computed(() => (this.markErr() === null ? null : attendanceErrorMessage(this.markErr())));
  private dayRequest?: Subscription | undefined;
  private changesRequest?: Subscription | undefined;

  readonly name = computed(() => this.row()?.staffName ?? this.paramName() ?? '');
  readonly designation = computed(() => this.row()?.designation ?? '');
  readonly dateText = computed(() => formatIsoDate(this.date() ?? ''));
  readonly status = computed<AttendanceStatusCode | null>(() => this.row()?.status ?? null);
  /** A stored LEAVE reads as Absent, so it is re-markable as Present or Absent. */
  readonly shownStatus = computed(() => dashboardStatusOf(this.status()));
  private readonly rowRef = computed(() => {
    const r = this.row();
    return r === null ? null : { status: r.status, checkIn: r.checkIn, checkOut: r.checkOut, note: r.note };
  });
  readonly actions = computed(() => attendanceActionsFor(this.rowRef(), this.date() ?? '', istToday(new Date()), this.can));
  /** A check-in stamped later than this device's clock offers no check-out yet. */
  readonly canCheckOut = computed(() => {
    const ref = this.rowRef();
    return this.actions().checkOut && ref !== null && checkOutNowBody(ref, new Date()) !== null;
  });
  readonly anyAction = computed(
    () => this.actions().statuses.length > 0 || this.actions().checkIn || this.canCheckOut() || this.actions().openCorrection,
  );
  readonly markTitle = computed(() =>
    this.status() === null || !this.actions().openCorrection ? at('staff.attendanceDetail.mark') : at('staff.attendanceDetail.correct'),
  );
  readonly hintText = computed(() => {
    const hint = this.actions().hint;
    return hint === null ? '' : at(hint);
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const q = parseAttendanceQuery((key) => params.get(key), istToday(new Date()));
      const changed = q.staffId !== this.staffId() || q.date !== this.date();
      this.paramName.set(q.name);
      if (!changed) return;
      this.staffId.set(q.staffId);
      this.date.set(q.date);
      this.row.set(null);
      this.changes.set([]);
      this.markErr.set(null);
      this.loadDay();
    });
  }

  loadDay(): void {
    const staffId = this.staffId();
    const date = this.date();
    this.dayRequest?.unsubscribe();
    if (staffId === undefined || date === undefined) return;
    this.loading.set(true);
    this.loadErr.set(null);
    this.dayRequest = this.api
      .list({ staffId, from: date, to: date, limit: 1 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          const row = dto.items[0] ?? null;
          this.row.set(row);
          this.loading.set(false);
          if (row !== null) this.loadChanges(staffId, date);
        },
        error: (err: unknown) => {
          this.loadErr.set(err);
          this.loading.set(false);
        },
      });
  }

  private loadChanges(staffId: string, date: string): void {
    this.changesRequest?.unsubscribe();
    this.changesLoading.set(true);
    this.changesErr.set(null);
    this.changesRequest = this.api
      .history(staffId, date)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.changes.set(toAttendanceChanges(dto, new Date()));
          this.changesLoading.set(false);
        },
        error: (err: unknown) => {
          this.changesErr.set(err);
          this.changesLoading.set(false);
        },
      });
  }

  markStatus(code: AttendanceStatusCode): void {
    this.send(markStatusBody(code, this.rowRef()));
  }

  checkInNow(): void {
    this.send(checkInNowBody(new Date(), this.row()?.note));
  }

  checkOutNow(): void {
    const ref = this.rowRef();
    const body = ref === null ? null : checkOutNowBody(ref, new Date());
    if (body !== null) this.send(body);
  }

  openCorrection(): void {
    this.nav.go('correction', { staffId: this.staffId(), date: this.date(), name: this.name() || undefined });
  }

  private send(body: MarkAttendanceBody): void {
    const staffId = this.staffId();
    const date = this.date();
    if (staffId === undefined || date === undefined || this.pending()) return;
    this.pending.set(true);
    this.markErr.set(null);
    this.api
      .mark(staffId, date, body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.pending.set(false);
          this.loadDay();
        },
        error: (err: unknown) => {
          this.pending.set(false);
          this.markErr.set(err);
        },
      });
  }

  timeOf(iso: string | null): string {
    return iso === null ? at('staff.common.none') : formatAdminDate(iso, new Date());
  }

  statusLabel(status: AttendanceStatusCode | null): string {
    return attendanceStatusLabel(status);
  }

  changeTitle(c: AttendanceChange): string {
    return attendanceChangeTitle(c);
  }

  trackChange(_: number, c: AttendanceChange): string {
    return c.id;
  }
}
