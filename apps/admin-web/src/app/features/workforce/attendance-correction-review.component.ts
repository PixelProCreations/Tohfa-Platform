/**
 * The two dialogs of Attendance Correction (mobile AttendanceCorrectionScreen): "Review Correction"
 * (a summary table, Edit Details / Confirm Correction) and the "Attendance Corrected" notice that
 * mobile shows as an Alert, whose OK leaves the screen. Presentational: the parent sends the PUT.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import type { AttendanceStatusCode } from './workforce-attendance.api';
import { attendanceStatusBadge, attendanceStatusLabel } from './workforce-attendance.logic';
import { at } from './workforce-attendance.strings';

export interface CorrectionReview {
  name: string;
  staffCode: string;
  dateText: string;
  currentStatus: AttendanceStatusCode | null;
  updatedStatus: AttendanceStatusCode | null;
}

@Component({
  selector: 'tohfa-attendance-correction-review',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-attendance.css'],
  template: `
    <div *ngIf="mode === 'review'" class="wf-modal-backdrop" (click)="edit.emit()">
      <div class="wf-modal" role="dialog" aria-modal="true" [attr.aria-label]="at('staffAccess.correction.review')" (click)="$event.stopPropagation()">
        <div class="wf-modal-head">
          <h3>{{ at('staffAccess.correction.review') }}</h3>
          <button type="button" class="btn btn-outline btn-sm" [attr.aria-label]="at('staff.common.close')" (click)="edit.emit()">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="wf-modal-body">
          <p class="wf-page-sub">{{ at('staffAccess.correction.reviewSubtitle') }}</p>
          <table class="at-review-table">
            <tr>
              <th scope="row">{{ at('staffAccess.correction.staffName') }}</th>
              <td>{{ review.name }}</td>
            </tr>
            <tr>
              <th scope="row">{{ at('staffAccess.correction.staffId') }}</th>
              <td>{{ review.staffCode }}</td>
            </tr>
            <tr>
              <th scope="row">{{ at('staffAccess.correction.date') }}</th>
              <td>{{ review.dateText }}</td>
            </tr>
            <tr>
              <th scope="row">{{ at('staffAccess.correction.shift') }}</th>
              <td>{{ at('staff.common.none') }}</td>
            </tr>
            <tr>
              <th scope="row">{{ at('staffAccess.correction.currentStatus') }}</th>
              <td><span class="badge" [ngClass]="badge(review.currentStatus)">{{ label(review.currentStatus) }}</span></td>
            </tr>
            <tr>
              <th scope="row">{{ at('staffAccess.correction.updatedStatus') }}</th>
              <td><span class="badge" [ngClass]="badge(review.updatedStatus)">{{ label(review.updatedStatus) }}</span></td>
            </tr>
            <tr>
              <th scope="row">{{ at('staffAccess.correction.reasonCategory') }}</th>
              <td>{{ at('staff.common.none') }}</td>
            </tr>
          </table>
          <p *ngIf="error" class="wf-error" role="alert">{{ error }}</p>
        </div>
        <div class="wf-modal-foot">
          <button type="button" class="btn btn-outline" (click)="edit.emit()">{{ at('staffAccess.correction.editDetails') }}</button>
          <button type="button" class="btn btn-primary" [disabled]="pending" (click)="confirm.emit()">{{ at('staffAccess.correction.confirm') }}</button>
        </div>
      </div>
    </div>

    <div *ngIf="mode === 'done'" class="wf-modal-backdrop">
      <div class="wf-modal" role="alertdialog" aria-modal="true" [attr.aria-label]="at('staffAccess.correction.doneTitle')">
        <div class="wf-modal-head">
          <h3>{{ at('staffAccess.correction.doneTitle') }}</h3>
        </div>
        <div class="wf-modal-body">
          <p>{{ doneMessage() }}</p>
        </div>
        <div class="wf-modal-foot">
          <button type="button" class="btn btn-primary" (click)="ok.emit()">{{ at('staffAccess.common.ok') }}</button>
        </div>
      </div>
    </div>
  `,
})
export class AttendanceCorrectionReviewComponent {
  @Input({ required: true }) mode: 'review' | 'done' | null = null;
  @Input({ required: true }) review!: CorrectionReview;
  @Input() pending = false;
  @Input() error: string | null = null;
  @Output() readonly edit = new EventEmitter<void>();
  @Output() readonly confirm = new EventEmitter<void>();
  @Output() readonly ok = new EventEmitter<void>();

  readonly at = at;

  label(status: AttendanceStatusCode | null): string {
    return attendanceStatusLabel(status);
  }

  badge(status: AttendanceStatusCode | null): string {
    return attendanceStatusBadge(status);
  }

  doneMessage(): string {
    return at('staffAccess.correction.doneMessage', {
      name: this.review.name,
      date: this.review.dateText,
      status: attendanceStatusLabel(this.review.updatedStatus),
    });
  }
}
