/**
 * Lightweight modal dialog used by the Add Farm Records "+ Add" buttons (Diary / Plant / Crops / Livestock / Assets).
 *
 * UI ONLY. Validates non-empty (and decimal/date when requested) and emits the trimmed value so the
 * host form can append the new option to its local dropdown list or populate the field immediately.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DialogFocusDirective } from '../farmers/dialog-focus.directive';

let nextQuickAddId = 0;

@Component({
  selector: 'tohfa-farm-records-quick-add-dialog',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogFocusDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .qa-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1200;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-16);
        background: var(--tohfa-backdrop);
      }
      .qa-dialog {
        display: flex;
        flex-direction: column;
        width: min(440px, 100%);
        padding: 0;
        overflow: hidden;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .qa-head {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-16) var(--space-20);
        border-bottom: var(--border-divider);
        background: var(--tohfa-amber-tint);
      }
      .qa-head-icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-amber);
      }
      .qa-title {
        flex: 1;
        min-width: 0;
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .qa-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .qa-close:hover {
        background: var(--tohfa-page);
      }
      .qa-close:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .qa-close .icon {
        font-size: var(--icon-btn);
      }
      .qa-body {
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        padding: var(--space-20);
      }
      .qa-label {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .qa-req {
        color: var(--err);
      }
      .qa-control {
        position: relative;
        display: flex;
        align-items: center;
      }
      .qa-input {
        width: 100%;
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-input);
      }
      .qa-input.invalid {
        border-color: var(--err);
      }
      input[type='date'].qa-input {
        padding-right: var(--space-32);
      }
      input[type='date'].qa-input::-webkit-calendar-picker-indicator {
        position: absolute;
        right: 0;
        width: var(--tohfa-min-touch-target);
        height: 100%;
        opacity: 0;
        cursor: pointer;
      }
      .qa-trail {
        position: absolute;
        right: var(--space-12);
        font-size: var(--icon-input);
        color: var(--tohfa-slate);
        pointer-events: none;
      }
      .qa-error {
        margin: 0;
        font-size: var(--fs-cap);
        color: var(--err);
      }
      .qa-foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-10);
        padding: var(--space-14) var(--space-20) var(--space-18);
        border-top: var(--border-divider);
      }
      .qa-foot .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
    `,
  ],
  template: `
    <div class="qa-backdrop" (click)="onBackdropClick($event)">
      <div
        class="tohfa-card qa-dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="titleId"
        tohfaDialogFocus
        (keydown.escape)="onEscape($event)"
      >
        <div class="qa-head">
          <span class="material-symbols-outlined qa-head-icon" aria-hidden="true">add_circle</span>
          <h2 class="qa-title" [id]="titleId">{{ title }}</h2>
          <button type="button" class="qa-close" aria-label="Close" (click)="cancelled.emit()">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
        </div>

        <form novalidate (ngSubmit)="submit()">
          <div class="qa-body">
            <label class="qa-label" [for]="inputId">
              {{ label }} <span class="qa-req" aria-hidden="true">*</span>
            </label>
            <div class="qa-control">
              <input
                [type]="inputMode === 'date' ? 'date' : 'text'"
                [attr.inputmode]="inputMode === 'decimal' ? 'decimal' : null"
                [id]="inputId"
                name="quickAddValue"
                class="tohfa-input qa-input"
                [class.invalid]="error() !== ''"
                [placeholder]="placeholder"
                [attr.aria-invalid]="error() ? 'true' : null"
                [attr.aria-describedby]="error() ? errorId : null"
                [ngModel]="value()"
                (ngModelChange)="onValueChange($event)"
              />
              <span *ngIf="inputMode === 'date'" class="material-symbols-outlined qa-trail" aria-hidden="true">
                calendar_today
              </span>
            </div>
            <p class="qa-error" *ngIf="error()" [id]="errorId" role="alert">{{ error() }}</p>
          </div>

          <div class="qa-foot">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="cancelled.emit()">Cancel</button>
            <button type="submit" class="tohfa-btn tohfa-btn-primary-l">{{ confirmLabel }}</button>
          </div>
        </form>
      </div>
    </div>
  `,
})
export class FarmRecordsQuickAddDialogComponent {
  @Input({ required: true }) title = '';
  @Input({ required: true }) label = '';
  @Input() placeholder = '';
  @Input() inputMode: 'text' | 'decimal' | 'date' = 'text';
  @Input() confirmLabel = 'Add';
  @Input() set initialValue(val: string) {
    this.value.set(val ?? '');
    this.error.set('');
  }

  @Output() readonly confirmed = new EventEmitter<string>();
  @Output() readonly cancelled = new EventEmitter<void>();

  private readonly uid = nextQuickAddId++;
  readonly titleId = `fr-qa-title-${this.uid}`;
  readonly inputId = `fr-qa-input-${this.uid}`;
  readonly errorId = `fr-qa-err-${this.uid}`;

  readonly value = signal('');
  readonly error = signal('');

  onValueChange(raw: string | null): void {
    const next =
      this.inputMode === 'decimal'
        ? (raw ?? '').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
        : (raw ?? '');
    this.value.set(next);
    if (this.error()) this.error.set('');
  }

  onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.cancelled.emit();
  }

  onEscape(event: Event): void {
    event.stopPropagation();
    this.cancelled.emit();
  }

  submit(): void {
    const trimmed = this.value().trim();
    if (!trimmed) {
      this.error.set('Please enter a value.');
      return;
    }
    if (this.inputMode === 'decimal') {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n <= 0) {
        this.error.set('Enter a valid positive number.');
        return;
      }
    }
    this.confirmed.emit(trimmed);
  }
}
