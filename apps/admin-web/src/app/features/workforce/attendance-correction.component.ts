/**
 * Attendance Correction (`/workforce?view=correction&staffId=[&date=][&name=]`), the Super Admin
 * mobile AttendanceCorrectionScreen (SA-M14-S02): correct one staff member's mark for one day, then
 * review and confirm.
 *   GET /admin/staff-attendance?staffId&from=date&to=date&limit=1   the day's current mark
 *   PUT /admin/staff-attendance/staff/{id}/{date}                   the correction
 *   GET /admin/warehouse-staff/{id}   only when opened from Staff Detail (no `date`): mobile has
 *                                     that member's record there, for the staff code and status.
 *
 * The host opens it only with admin.staff.attendance.mark AND .correct (BR-84t). Opened without a
 * date the day defaults to today; a caller without `correct` would have the date fixed to today
 * (BR-84q, kept as mobile does). Remarks are required and become the note; times only for Present.
 * Shift and Reason Category have no API field, so they show the module's dash (mobile stubs).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import {
  isFullAttendanceDto,
  isFullStaffDto,
  type AttendanceRowDto,
  type AttendanceStatusCode,
  type StaffReadDto,
} from './workforce-attendance.api';
import { clampToToday, formatIsoDate, isoToIstHhMm } from './workforce-attendance.dates';
import {
  CORRECTION_NOTE_MAX,
  SELECTABLE_ATTENDANCE_STATUSES,
  attendanceEarliestEditableDate,
  attendanceErrorMessage,
  attendanceStatusBadge,
  attendanceStatusLabel,
  buildCorrectionBody,
  canMarkAttendanceOn,
  dashboardStatusOf,
  parseAttendanceQuery,
  type CorrectionForm,
} from './workforce-attendance.logic';
import { AttendanceCorrectionReviewComponent, type CorrectionReview } from './attendance-correction-review.component';
import { WorkforceAttendanceService } from './workforce-attendance.service';
import { at } from './workforce-attendance.strings';
import { STAFF_CODES, istToday, workforceInitials } from './workforce.logic';
import { WorkforceNav } from './workforce.nav';
import { WORKFORCE_STRINGS } from './workforce.strings';

@Component({
  selector: 'tohfa-attendance-correction',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, AttendanceCorrectionReviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-attendance.css'],
  template: `
    <header class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">edit_note</span>
        </span>
        <div>
          <h1 class="wf-title">{{ at('staffAccess.correction.title') }}</h1>
          <p class="wf-page-sub">{{ review().name }} · {{ review().dateText }}</p>
        </div>
      </div>
      <div class="wf-actions">
        <button *ngIf="staffId() !== undefined && dayAllowed()" type="button" class="btn btn-primary" (click)="openReview()">
          <span class="material-symbols-outlined" aria-hidden="true">edit</span>
          {{ at('staffAccess.correction.review') }}
        </button>
        <button type="button" class="btn btn-outline" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          {{ w['workforce.back'] }}
        </button>
      </div>
    </header>

    <tohfa-customer-state
      *ngIf="staffId() === undefined"
      kind="empty"
      icon="event_busy"
      [title]="at('staff.attendanceDetail.missing.title')"
      [subtitle]="at('staff.attendanceDetail.missing.subtitle')"
    ></tohfa-customer-state>
    <tohfa-customer-state
      *ngIf="staffId() !== undefined && !dayAllowed()"
      kind="empty"
      icon="lock"
      [title]="at('staff.denied.title')"
      [subtitle]="at('staff.attendanceDetail.pastDayLocked')"
    ></tohfa-customer-state>

    <ng-container *ngIf="staffId() !== undefined && dayAllowed()">
      <section class="wf-hero">
        <div class="wf-avatar-cell">
          <span class="wf-avatar lg" aria-hidden="true">{{ initials(review().name) }}</span>
          <div>
            <p class="name">{{ review().name }}</p>
            <p class="meta">{{ at('staffAccess.correction.staffMeta', { code: review().staffCode, status: staffStatusText() }) }}</p>
          </div>
        </div>
        <span class="badge" [ngClass]="badge(currentStatus())">{{ label(currentStatus()) }}</span>
      </section>

      <div class="wf-detail-grid">
        <section class="wf-panel">
          <div class="wf-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">edit_calendar</span>{{ at('staffAccess.correction.details') }}</h2>
          </div>
          <div class="wf-panel-body">
            <div class="at-form-grid">
              <label class="field">
                <span class="label">{{ at('staffAccess.correction.selectDate') }}<span class="at-required">{{ at('staffAccess.common.required') }}</span></span>
                <input
                  class="input"
                  type="date"
                  [max]="today"
                  [attr.min]="earliest() ?? null"
                  [disabled]="dateLocked()"
                  [value]="date()"
                  (change)="pickDate($any($event.target).value)"
                />
                <span *ngIf="dateLocked()" class="at-sub">{{ at('staffAccess.correction.todayOnly') }}</span>
              </label>
              <label class="field">
                <span class="label">{{ at('staffAccess.correction.updatedStatus') }}<span class="at-required">{{ at('staffAccess.common.required') }}</span></span>
                <select class="select" [attr.aria-label]="at('staffAccess.correction.selectStatus')" (change)="pickStatus($any($event.target).value)">
                  <option value="" [selected]="form().status === null">{{ dash }}</option>
                  <option *ngFor="let s of statuses" [value]="s" [selected]="form().status === s">{{ label(s) }}</option>
                </select>
              </label>
              <label class="field">
                <span class="label">
                  {{ at('staffAccess.correction.checkIn') }}<span *ngIf="present()" class="at-required">{{ at('staffAccess.common.required') }}</span>
                </span>
                <input
                  class="input"
                  type="text"
                  inputmode="numeric"
                  [disabled]="!present()"
                  [placeholder]="present() ? at('staffAccess.correction.timePlaceholder') : dash"
                  [value]="present() ? form().checkIn : ''"
                  (input)="patch({ checkIn: $any($event.target).value })"
                />
              </label>
              <label class="field">
                <span class="label">{{ at('staffAccess.correction.checkOut') }}</span>
                <input
                  class="input"
                  type="text"
                  inputmode="numeric"
                  [disabled]="!present()"
                  [placeholder]="present() ? at('staffAccess.correction.timePlaceholder') : dash"
                  [value]="present() ? form().checkOut : ''"
                  (input)="patch({ checkOut: $any($event.target).value })"
                />
              </label>
              <label class="field">
                <span class="label">{{ at('staffAccess.correction.reasonCategory') }}</span>
                <select class="select" disabled>
                  <option>{{ dash }}</option>
                </select>
              </label>
            </div>
            <label class="field">
              <span class="label">{{ at('staffAccess.correction.remarks') }}<span class="at-required">{{ at('staffAccess.common.required') }}</span></span>
              <textarea
                class="input at-textarea"
                [attr.maxlength]="noteMax"
                [placeholder]="at('staffAccess.correction.remarksPlaceholder')"
                [value]="form().remarks"
                (input)="patch({ remarks: $any($event.target).value })"
              ></textarea>
            </label>
            <p *ngIf="formError() !== null" class="wf-error" role="alert">{{ formError() }}</p>
          </div>
        </section>

        <section class="wf-panel">
          <div class="wf-panel-head">
            <h2><span class="material-symbols-outlined" aria-hidden="true">fact_check</span>{{ at('staffAccess.correction.record') }}</h2>
          </div>
          <div class="wf-panel-body">
            <tohfa-customer-state *ngIf="loading()" kind="loading"></tohfa-customer-state>
            <tohfa-customer-state *ngIf="!loading() && loadError() !== null" kind="error" [message]="loadError()" (retry)="loadDay()"></tohfa-customer-state>
            <div class="kv">
              <span class="kv-label">{{ at('staffAccess.correction.date') }}</span>
              <span class="kv-value">{{ review().dateText }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ at('staffAccess.correction.shift') }}</span>
              <span class="kv-value">{{ dash }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ at('staffAccess.correction.currentStatus') }}</span>
              <span class="badge" [ngClass]="badge(currentStatus())">{{ label(currentStatus()) }}</span>
            </div>
          </div>
        </section>
      </div>

      <div class="wf-footer-bar">
        <button type="button" class="btn btn-outline" (click)="nav.back()">{{ at('staff.common.cancel') }}</button>
        <button type="button" class="btn btn-primary" (click)="openReview()">{{ at('staffAccess.correction.review') }}</button>
      </div>

      <tohfa-attendance-correction-review
        [mode]="dialog()"
        [review]="review()"
        [pending]="pending()"
        [error]="markError()"
        (edit)="dialog.set(null)"
        (confirm)="confirm()"
        (ok)="nav.back()"
      ></tohfa-attendance-correction-review>
    </ng-container>
  `,
})
export class AttendanceCorrectionComponent {
  readonly nav = inject(WorkforceNav);
  private readonly api = inject(WorkforceAttendanceService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly at = at;
  readonly w = WORKFORCE_STRINGS;
  readonly initials = workforceInitials;
  readonly dash = at('staff.common.none');
  readonly statuses = SELECTABLE_ATTENDANCE_STATUSES;
  readonly noteMax = CORRECTION_NOTE_MAX;
  readonly today = istToday(new Date());
  private readonly can = (code: string) => this.rbac.can(code);
  readonly earliest = computed(() => attendanceEarliestEditableDate(this.today, this.can));
  /** BR-84: without admin.staff.attendance.correct the day is fixed to today. */
  readonly dateLocked = computed(() => this.earliest() !== undefined);

  readonly staffId = signal<string | undefined>(undefined);
  readonly date = signal(this.today);
  private readonly paramName = signal<string | undefined>(undefined);
  private readonly row = signal<AttendanceRowDto | null>(null);
  private readonly staff = signal<StaffReadDto | null>(null);
  readonly loading = signal(false);
  private readonly loadErr = signal<unknown>(null);
  readonly loadError = computed(() => (this.loadErr() === null ? null : attendanceErrorMessage(this.loadErr())));
  readonly form = signal<CorrectionForm>({ status: null, checkIn: '', checkOut: '', remarks: '' });
  readonly formError = signal<string | null>(null);
  readonly dialog = signal<'review' | 'done' | null>(null);
  readonly pending = signal(false);
  private readonly markErr = signal<unknown>(null);
  readonly markError = computed(() => (this.markErr() === null ? null : attendanceErrorMessage(this.markErr())));
  private dayRequest?: Subscription | undefined;
  private staffRequest?: Subscription | undefined;

  readonly dayAllowed = computed(() => canMarkAttendanceOn(this.date(), this.today, this.can));
  readonly present = computed(() => this.form().status === 'PRESENT');
  readonly currentStatus = computed<AttendanceStatusCode | null>(() => dashboardStatusOf(this.row()?.status ?? null));
  readonly staffStatusText = computed(() => {
    const s = this.staff();
    return s !== null && isFullStaffDto(s) ? at(s.status === 'ACTIVE' ? 'staff.status.ACTIVE' : 'staff.status.INACTIVE') : this.dash;
  });
  readonly review = computed<CorrectionReview>(() => {
    const row = this.row();
    const staff = this.staff();
    const rowCode = row !== null && isFullAttendanceDto(row) ? row.staffCode : undefined;
    const staffCode = staff !== null && isFullStaffDto(staff) ? staff.staffCode : undefined;
    return {
      name: row?.staffName ?? this.paramName() ?? staff?.fullName ?? this.dash,
      staffCode: rowCode ?? staffCode ?? this.dash,
      dateText: formatIsoDate(this.date()),
      currentStatus: this.currentStatus(),
      updatedStatus: this.form().status,
    };
  });

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const q = parseAttendanceQuery((key) => params.get(key), this.today);
      this.paramName.set(q.name);
      const date = q.date ?? this.today;
      if (q.staffId === this.staffId() && date === this.date()) return;
      this.staffId.set(q.staffId);
      this.date.set(date);
      this.form.set({ status: null, checkIn: '', checkOut: '', remarks: '' });
      this.formError.set(null);
      this.dialog.set(null);
      this.staff.set(null);
      // Opened from Staff Detail (no day): mobile holds that member's record; read it for code and status.
      if (q.staffId !== undefined && q.date === undefined && this.can(STAFF_CODES.listView)) this.loadStaff(q.staffId);
      this.loadDay();
    });
  }

  loadDay(): void {
    const staffId = this.staffId();
    this.dayRequest?.unsubscribe();
    this.row.set(null);
    if (staffId === undefined || !this.dayAllowed()) return;
    const date = this.date();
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
          // Prefill the times from the day's current mark.
          this.patch({ checkIn: isoToIstHhMm(row?.checkIn ?? null), checkOut: isoToIstHhMm(row?.checkOut ?? null) });
        },
        error: (err: unknown) => {
          this.loadErr.set(err);
          this.loading.set(false);
        },
      });
  }

  private loadStaff(id: string): void {
    this.staffRequest?.unsubscribe();
    this.staffRequest = this.api
      .staff(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (dto) => this.staff.set(dto), error: () => this.staff.set(null) });
  }

  pickDate(value: string): void {
    if (this.dateLocked() || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    const day = clampToToday(value, this.today);
    if (day === this.date()) return;
    this.date.set(day);
    this.loadDay();
  }

  pickStatus(value: string): void {
    const status = SELECTABLE_ATTENDANCE_STATUSES.find((s) => s === value) ?? null;
    this.patch({ status });
  }

  patch(change: Partial<CorrectionForm>): void {
    this.form.update((prev) => ({ ...prev, ...change }));
  }

  openReview(): void {
    const result = buildCorrectionBody(this.date(), this.form());
    if (!result.ok) {
      this.formError.set(at(result.errorKey));
      return;
    }
    this.formError.set(null);
    this.markErr.set(null);
    this.dialog.set('review');
  }

  confirm(): void {
    const staffId = this.staffId();
    const result = buildCorrectionBody(this.date(), this.form());
    if (staffId === undefined || !result.ok || this.pending()) return;
    this.pending.set(true);
    this.markErr.set(null);
    this.api
      .mark(staffId, this.date(), result.body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.pending.set(false);
          this.dialog.set('done');
          this.loadDay();
        },
        error: (err: unknown) => {
          this.pending.set(false);
          this.markErr.set(err);
        },
      });
  }

  label(status: AttendanceStatusCode | null): string {
    return attendanceStatusLabel(status);
  }

  badge(status: AttendanceStatusCode | null): string {
    return attendanceStatusBadge(status);
  }
}
