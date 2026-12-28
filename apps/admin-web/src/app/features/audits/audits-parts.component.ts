/** The small shared pieces of the Audit Management views: header, label / value rows, the reason popup and "no access". */
import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { PricingEmptyComponent } from '../pricing/pricing-parts.component';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { inputValue } from '../produce/produce.resource';
import type { RecordRow } from './audits-records.logic';
import { REASON_MAX, isValidReason } from './audits-schedule.logic';
import { AuditsNav } from './audits.nav';
import { at } from './audits.strings';

@Component({
  selector: 'tohfa-au-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './audits-shared.css'],
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">fact_check</span></span>
        <div>
          <h1 class="ck-title">{{ title() }}</h1>
          @if (subtitle()) {
            <p class="ck-subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="ck-header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn pc-back-btn" data-testid="audits.back" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ t('admin.audits.web.back') }}</span>
        </button>
      </div>
    </header>
  `,
})
export class AuditsHeaderComponent {
  readonly nav = inject(AuditsNav);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly t = at;
}

@Component({
  selector: 'tohfa-au-rows',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css'],
  template: `
    @for (row of rows(); track row.id) {
      <div class="kv">
        <span class="kv-label">{{ row.label }}</span>
        <span class="kv-value" [attr.data-testid]="'audits.value.' + row.id">{{ row.value }}</span>
      </div>
    }
  `,
})
export class AuditsRowsComponent {
  readonly rows = input.required<readonly RecordRow[]>();
}

/** The reason a cancel or a red flag needs (3 to 500 characters). The caller sends it and hands back the failure. */
@Component({
  selector: 'tohfa-au-reason',
  standalone: true,
  imports: [ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css'],
  template: `
    <tohfa-produce-modal [title]="title()" (closed)="closed.emit()">
      <ng-content></ng-content>
      <label class="field">
        <span class="label">{{ t('admin.audits.schedule.cancel.reasonLabel') }}</span>
        <textarea
          class="input"
          rows="4"
          data-autofocus
          data-testid="audits.reason"
          [attr.maxlength]="max"
          [placeholder]="placeholder()"
          [value]="reason()"
          (input)="type($event)"
        ></textarea>
      </label>
      @if (message(); as m) {
        <p class="error-text" role="alert">{{ m }}</p>
      }
      <div class="btn-row">
        <button type="button" class="btn" (click)="closed.emit()">{{ dismissLabel() }}</button>
        <button type="button" class="btn btn-danger" data-testid="audits.reason.submit" [disabled]="busy()" (click)="submit()">
          {{ busy() ? t('admin.audits.records.redFlag.submitting') : confirmLabel() }}
        </button>
      </div>
    </tohfa-produce-modal>
  `,
})
export class AuditsReasonComponent {
  readonly title = input.required<string>();
  readonly placeholder = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly dismissLabel = input.required<string>();
  readonly busy = input(false);
  readonly failure = input<string | null>(null);
  readonly confirmed = output<string>();
  readonly closed = output<void>();

  readonly t = at;
  readonly max = REASON_MAX;
  readonly reason = signal('');
  private readonly invalid = signal(false);
  readonly message = computed(() => (this.invalid() ? at('admin.audits.schedule.cancel.reasonInvalid') : this.failure()));

  type(event: Event): void {
    this.reason.set(inputValue(event));
    this.invalid.set(false);
  }

  submit(): void {
    const valid = isValidReason(this.reason());
    this.invalid.set(!valid);
    if (valid) this.confirmed.emit(this.reason());
  }
}

/** A view the caller holds no docs/rbac.json code for: nothing is requested. The server enforces it again. */
@Component({
  selector: 'tohfa-au-denied',
  standalone: true,
  imports: [AuditsHeaderComponent, PricingEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-au-header [title]="t('admin.audits.management.header.title')"></tohfa-au-header>
    <tohfa-pr-empty [title]="t('admin.audits.management.day.noAccess')"></tohfa-pr-empty>
  `,
})
export class AuditsDeniedComponent {
  readonly t = at;
}
