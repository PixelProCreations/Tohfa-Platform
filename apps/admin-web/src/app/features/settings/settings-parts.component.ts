/**
 * Small pieces the Settings screens share: the confirmation dialog (mobile ProfileParts
 * ConfirmDialog) and the one-button notice (mobile Alert.alert).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { SETTINGS_STRINGS } from './settings.strings';

const DIALOG_STYLES = `
  .overlay {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--tohfa-neutral-950, var(--tohfa-ink)) 45%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }
  .dialog {
    background: var(--tohfa-surface);
    border-radius: var(--r-dialog);
    box-shadow: var(--shadow-dialog);
    padding: var(--space-24);
    width: min(420px, 92vw);
    text-align: center;
  }
  .dialog-icon {
    width: 48px;
    height: 48px;
    border-radius: var(--r-circle);
    background: var(--tohfa-amber-tint);
    color: var(--tohfa-amber);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: var(--space-10);
  }
  .dialog-icon.danger {
    background: var(--err-bg);
    color: var(--err);
  }
  .dialog h2 {
    margin: 0 0 var(--space-8);
    font-size: var(--fs-title-dialog);
  }
  .dialog p {
    margin: 0;
    color: var(--tohfa-slate);
    white-space: pre-line;
  }
  .dialog .btn-row {
    justify-content: center;
    margin-top: var(--space-20);
  }
`;

@Component({
  selector: 'tohfa-settings-confirm',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [DIALOG_STYLES],
  template: `
    <div class="overlay" (click)="cancelled.emit()">
      <div class="dialog" role="alertdialog" aria-modal="true" [attr.aria-label]="title" (click)="$event.stopPropagation()">
        <span *ngIf="icon" class="dialog-icon" [class.danger]="destructive" aria-hidden="true">
          <span class="material-symbols-outlined">{{ icon }}</span>
        </span>
        <h2>{{ title }}</h2>
        <p *ngIf="message">{{ message }}</p>
        <div class="btn-row">
          <button type="button" class="btn" (click)="cancelled.emit()">{{ s['settings.cancel'] }}</button>
          <button type="button" class="btn" [class.btn-danger]="destructive" [class.btn-primary]="!destructive" (click)="confirmed.emit()">
            {{ confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class SettingsConfirmComponent {
  @Input({ required: true }) title = '';
  @Input() message = '';
  @Input({ required: true }) confirmLabel = '';
  @Input() destructive = false;
  @Input() icon = '';
  @Output() readonly cancelled = new EventEmitter<void>();
  @Output() readonly confirmed = new EventEmitter<void>();
  readonly s = SETTINGS_STRINGS;

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.cancelled.emit();
  }
}

@Component({
  selector: 'tohfa-settings-notice',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./settings-shared.css'],
  styles: [DIALOG_STYLES],
  template: `
    <div class="overlay">
      <div class="dialog" role="alertdialog" aria-modal="true" [attr.aria-label]="title">
        <h2>{{ title }}</h2>
        <p *ngIf="body">{{ body }}</p>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" (click)="dismissed.emit()">{{ s['settings.ok'] }}</button>
        </div>
      </div>
    </div>
  `,
})
export class SettingsNoticeComponent {
  @Input({ required: true }) title = '';
  @Input() body = '';
  @Output() readonly dismissed = new EventEmitter<void>();
  readonly s = SETTINGS_STRINGS;
}
