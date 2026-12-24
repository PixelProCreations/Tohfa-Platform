/**
 * Small building blocks the customer detail screens share (mobile CustomersParts.tsx and
 * AsyncStates): the sub-page header, the async state card and the two-column info grid.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import type { InfoField } from './customers.logic';
import { ASYNC_STRINGS, DETAIL_STRINGS } from './customers.strings';

/** Back button, title chip, title and the customer name under it. Actions go in the content slot. */
@Component({
  selector: 'tohfa-customer-page-header',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [':host { padding-bottom: 0; }'],
  template: `
    <header class="page-header">
      <div class="page-title-wrap">
        <span class="page-title-chip" aria-hidden="true">
          <span class="material-symbols-outlined">{{ icon }}</span>
        </span>
        <div>
          <h1 class="page-title">{{ title }}</h1>
          <p *ngIf="subtitle" class="page-subtitle">{{ subtitle }}</p>
        </div>
      </div>
      <div class="header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn btn-outline" [attr.aria-label]="backText || backLabel" (click)="back.emit()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ backText }}</span>
        </button>
      </div>
    </header>
  `,
})
export class CustomerPageHeaderComponent {
  @Input({ required: true }) title = '';
  @Input() subtitle: string | null | undefined;
  @Input() icon = 'person';
  @Input() backText = 'Back';
  @Output() readonly back = new EventEmitter<void>();
  readonly backLabel = DETAIL_STRINGS.BACK_A11Y;
}

/** Loading / error (with Retry) / empty, with mobile's AsyncStates texts. */
@Component({
  selector: 'tohfa-customer-state',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [':host { padding-bottom: 0; }'],
  template: `
    <div *ngIf="kind === 'loading'" class="state" role="status" aria-live="polite">
      <span class="material-symbols-outlined state-icon" aria-hidden="true">hourglass_empty</span>
      <p class="state-subtitle">{{ a.LOADING }}</p>
    </div>
    <div *ngIf="kind === 'error'" class="state error" role="alert">
      <span class="material-symbols-outlined state-icon" aria-hidden="true">error</span>
      <p class="state-title">{{ a.ERROR_TITLE }}</p>
      <p class="state-subtitle">{{ message }}</p>
      <button *ngIf="retryable" type="button" class="btn btn-primary" (click)="retry.emit()">{{ a.RETRY }}</button>
    </div>
    <div *ngIf="kind === 'empty'" class="state" role="status">
      <span class="material-symbols-outlined state-icon" aria-hidden="true">{{ icon }}</span>
      <p class="state-title">{{ title }}</p>
      <p *ngIf="subtitle" class="state-subtitle">{{ subtitle }}</p>
    </div>
  `,
})
export class CustomerStateComponent {
  @Input({ required: true }) kind: 'loading' | 'error' | 'empty' = 'loading';
  @Input() title = '';
  @Input() subtitle: string | null = null;
  @Input() message: string | null = null;
  @Input() icon = 'inbox';
  @Input() retryable = true;
  @Output() readonly retry = new EventEmitter<void>();
  readonly a = ASYNC_STRINGS;
}

/** Label-over-value pairs, two per row, as mobile's InfoGrid. */
@Component({
  selector: 'tohfa-info-grid',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [':host { padding-bottom: 0; }'],
  template: `
    <dl class="card info-grid">
      <div *ngFor="let row of rows" class="info-row">
        <div *ngFor="let f of row" class="info-cell">
          <dt class="info-label">{{ f.label }}</dt>
          <dd class="info-value">{{ f.value }}</dd>
        </div>
      </div>
    </dl>
  `,
})
export class InfoGridComponent {
  @Input({ required: true }) rows: InfoField[][] = [];
}
