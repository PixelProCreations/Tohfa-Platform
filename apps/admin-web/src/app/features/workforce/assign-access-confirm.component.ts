/**
 * The explicit confirmation mobile Assign Access asks before a BR-300 write (Alert.alert with
 * Cancel / Confirm): "Save permission changes?" before the PUT, "Reset to defaults?" (destructive)
 * before the DELETE. Nothing is sent until Confirm is pressed.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { rt } from './workforce-roles.strings';

@Component({
  selector: 'tohfa-wf-assign-access-confirm',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', './workforce-shared.css', './workforce-roles.css'],
  template: `
    <div class="wf-modal-backdrop" (click)="cancelled.emit()">
      <div class="wf-modal wr-confirm" role="alertdialog" aria-modal="true" [attr.aria-label]="title" (click)="$event.stopPropagation()">
        <div class="wf-modal-head">
          <h3>{{ title }}</h3>
          <button type="button" class="btn btn-outline btn-sm" (click)="cancelled.emit()" [attr.aria-label]="t('staffAccounts.assign.cancel')">
            <span class="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <div class="wf-modal-body">
          <p>{{ message }}</p>
        </div>
        <div class="wf-modal-foot">
          <button type="button" class="btn btn-outline" (click)="cancelled.emit()">{{ t('staffAccounts.assign.cancel') }}</button>
          <button type="button" class="btn" [class.btn-danger]="destructive" [class.btn-primary]="!destructive" (click)="confirmed.emit()">
            {{ t('staffAccounts.assign.confirm') }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class AssignAccessConfirmComponent {
  @Input({ required: true }) title = '';
  @Input() message = '';
  @Input() destructive = false;
  @Output() readonly cancelled = new EventEmitter<void>();
  @Output() readonly confirmed = new EventEmitter<void>();
  readonly t = rt;

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cancelled.emit();
  }
}
