/**
 * Small pieces shared by the Communities / Q&A views:
 * - `tohfa-ck-cc-state`: mobile's SectionList / AsyncStates (denied, loading, error + Retry, empty).
 * - `tohfa-ck-cc-confirm`: mobile's Alert.alert confirm prompt as an in-page dialog.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import type { SectionState } from './community-communities.logic';
import { COMMUNITY_STRINGS } from './community.strings';

@Component({
  selector: 'tohfa-ck-cc-state',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-customer-state
      *ngIf="state === 'denied'"
      kind="empty"
      icon="lock"
      [title]="s['community.denied.title']"
      [subtitle]="s['community.denied.subtitle']"
    ></tohfa-customer-state>
    <tohfa-customer-state *ngIf="state === 'loading'" kind="loading"></tohfa-customer-state>
    <tohfa-customer-state *ngIf="state === 'error'" kind="error" [message]="message()" (retry)="retry.emit()"></tohfa-customer-state>
    <tohfa-customer-state *ngIf="state === 'empty'" kind="empty" [title]="emptyTitle"></tohfa-customer-state>
  `,
})
export class CcStateComponent {
  @Input({ required: true }) state: SectionState = 'loading';
  @Input() error: unknown = null;
  @Input() emptyTitle = '';
  @Output() readonly retry = new EventEmitter<void>();
  readonly s = COMMUNITY_STRINGS;

  message(): string {
    return errorMessage(this.error);
  }
}

@Component({
  selector: 'tohfa-ck-cc-confirm',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./community-shared.css'],
  styles: [':host { display: contents; }'],
  template: `
    <div class="ck-overlay" (click)="cancel.emit()">
      <div class="ck-dialog" role="alertdialog" aria-modal="true" [attr.aria-label]="title" (click)="$event.stopPropagation()">
        <h2>{{ title }}</h2>
        <p>{{ message }}</p>
        <div class="btn-row">
          <button type="button" class="btn" (click)="cancel.emit()">{{ cancelText }}</button>
          <button type="button" class="btn" [class.btn-danger]="destructive" [class.btn-primary]="!destructive" (click)="confirm.emit()">
            {{ confirmText }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class CcConfirmComponent {
  @Input({ required: true }) title = '';
  @Input() message = '';
  @Input({ required: true }) confirmText = '';
  @Input({ required: true }) cancelText = '';
  @Input() destructive = false;
  @Output() readonly confirm = new EventEmitter<void>();
  @Output() readonly cancel = new EventEmitter<void>();
}
