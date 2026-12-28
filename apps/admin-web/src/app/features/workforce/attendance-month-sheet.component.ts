/**
 * One staff member's Present / Absent / Leave totals for one month (mobile AttendanceMonthSheet,
 * M14-05), opened from a By Staff row of Attendance History. The parent fetches
 * GET /admin/staff-attendance/summary?month&staffId; the counts are the server's (BR-84h).
 * Read-only.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { at } from './workforce-attendance.strings';

@Component({
  selector: 'tohfa-attendance-month-sheet',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-attendance.css'],
  template: `
    <div class="wf-modal-backdrop" (click)="close.emit()">
      <div class="wf-modal" role="dialog" aria-modal="true" [attr.aria-label]="title" (click)="$event.stopPropagation()">
        <div class="wf-modal-head">
          <h3>{{ title }}</h3>
          <button type="button" class="btn btn-outline btn-sm" [attr.aria-label]="at('staff.common.close')" (click)="close.emit()">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="wf-modal-body">
          <tohfa-customer-state *ngIf="loading" kind="loading"></tohfa-customer-state>
          <tohfa-customer-state *ngIf="!loading && error !== null" kind="error" [message]="error" (retry)="retry.emit()"></tohfa-customer-state>
          <div *ngIf="!loading && error === null && totals !== undefined" class="wf-kpi-grid cols-3">
            <div class="wf-kpi-card tone-ok">
              <div>
                <p class="wf-kpi-val">{{ totals.present }}</p>
                <p class="wf-kpi-lbl">{{ at('staff.kpi.present') }}</p>
              </div>
            </div>
            <div class="wf-kpi-card tone-err">
              <div>
                <p class="wf-kpi-val">{{ totals.absent }}</p>
                <p class="wf-kpi-lbl">{{ at('staff.kpi.absent') }}</p>
              </div>
            </div>
            <div class="wf-kpi-card tone-warn">
              <div>
                <p class="wf-kpi-val">{{ totals.leave }}</p>
                <p class="wf-kpi-lbl">{{ at('staff.kpi.leave') }}</p>
              </div>
            </div>
          </div>
          <p class="at-note">{{ at('staff.history.monthSheet.note') }}</p>
        </div>
        <div class="wf-modal-foot">
          <button type="button" class="btn btn-outline" (click)="close.emit()">{{ at('staff.common.close') }}</button>
        </div>
      </div>
    </div>
  `,
})
export class AttendanceMonthSheetComponent {
  @Input({ required: true }) title = '';
  /** Undefined until the summary has loaded (never zeros). */
  @Input() totals: { present: number; absent: number; leave: number } | undefined;
  @Input() loading = false;
  @Input() error: string | null = null;
  @Output() readonly retry = new EventEmitter<void>();
  @Output() readonly close = new EventEmitter<void>();

  readonly at = at;
}
