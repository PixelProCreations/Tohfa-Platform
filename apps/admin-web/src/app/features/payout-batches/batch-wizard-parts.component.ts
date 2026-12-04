/**
 * Pieces shared by the Create Payout Batch wizard (designs 39–43) and Payout Batch Details (58):
 * the single five-step stepper, the step-1/2 KPI tiles, and the Batch Summary card.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, signal } from '@angular/core';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';

@Component({
  selector: 'tohfa-batch-stepper',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host { display: block; }
      .stepper {
        display: flex; align-items: flex-start; margin: 0; padding: var(--space-16) var(--space-18);
        list-style: none; background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card);
      }
      .step { display: flex; flex-direction: column; align-items: center; gap: var(--space-6); flex: none; min-width: calc(var(--space-32) * 2); }
      .dot {
        display: inline-flex; align-items: center; justify-content: center;
        width: var(--space-24); height: var(--space-24); border-radius: var(--r-circle);
        background: var(--tohfa-divider); color: var(--tohfa-muted);
        font-size: var(--fs-badge); font-weight: var(--fw-bold);
      }
      .dot .icon { font-size: var(--fs-dense); }
      .label { font-size: var(--fs-badge); font-weight: var(--fw-semi); color: var(--tohfa-muted); white-space: nowrap; }
      .done .dot, .current .dot { background: var(--tohfa-amber); color: var(--tohfa-neutral-white); }
      .done .label, .current .label { color: var(--tohfa-amber-active); }
      .line { flex: 1 1 auto; margin-top: var(--space-12); border-top: 1px dashed var(--tohfa-border); }
      .line.done { border-top: 1px solid var(--tohfa-amber); }
    `,
  ],
  template: `
    <ol class="stepper" [attr.aria-label]="S.STEPPER_LABEL">
      <ng-container *ngFor="let label of S.STEPS; let i = index; let last = last">
        <li
          class="step"
          [class.done]="i + 1 < step || (completeAll && i + 1 === step)"
          [class.current]="i + 1 === step && !completeAll"
          [attr.aria-current]="i + 1 === step ? 'step' : null"
          [attr.aria-label]="i + 1 < step || completeAll ? S.stepDone(label) : label"
        >
          <span class="dot" aria-hidden="true">
            <span *ngIf="i + 1 < step || completeAll; else num" class="material-symbols-outlined icon">check</span>
            <ng-template #num>{{ i + 1 }}</ng-template>
          </span>
          <span class="label">{{ label }}</span>
        </li>
        <li *ngIf="!last" class="line" [class.done]="i + 1 < step" aria-hidden="true"></li>
      </ng-container>
    </ol>
  `,
})
export class BatchStepperComponent {
  /** 1-based current step. */
  @Input({ required: true }) step = 1;
  /** Step 5 is drawn ticked (design 43): the whole run is finished. */
  @Input() completeAll = false;
  readonly S = S;
}

export interface WizardKpi {
  icon: string;
  label: string;
  value: string;
  tone: 'ok' | 'amber' | 'warn' | 'err';
}

@Component({
  selector: 'tohfa-batch-kpis',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [PAYOUT_BATCH_STYLES, `:host { display: block; } .kpi-value { font-size: var(--fs-title); }`],
  template: `
    <ul class="kpis" [attr.aria-label]="S.WIZ_KPI_REGION">
      <li class="kpi" *ngFor="let k of kpis">
        <span class="kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value">{{ k.value }}</span>
        </span>
      </li>
    </ul>
  `,
})
export class BatchKpisComponent {
  @Input({ required: true }) kpis: readonly WizardKpi[] = [];
  readonly S = S;
}

export interface SummaryRow {
  label: string;
  value: string;
  /** Show a copy button (Batch ID). */
  copy?: boolean;
  strong?: boolean;
  /** Label in the accent colour (designs 42/43 draw some labels brown). */
  accent?: boolean;
}

@Component({
  selector: 'tohfa-batch-summary-card',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      :host { display: block; }
      .kv-row dt.accent { color: var(--tohfa-brown); }
      .copied { font-size: var(--fs-badge); color: var(--ok); }
    `,
  ],
  template: `
    <section class="card">
      <h2 class="card-head" [class.plain]="plainHead">
        <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">{{ icon }}</span>{{ title }}</span>
      </h2>
      <dl class="kv">
        <div class="kv-row" *ngFor="let r of rows" [class.strong]="r.strong">
          <dt [class.accent]="r.accent">{{ r.label }}</dt>
          <dd>
            {{ r.value }}
            <button *ngIf="r.copy" type="button" class="copy" [attr.aria-label]="S.COPY" (click)="copy(r.value)">
              <span class="material-symbols-outlined icon" aria-hidden="true">content_copy</span>
            </button>
            <span *ngIf="r.copy && copied()" class="copied" role="status">{{ S.COPIED }}</span>
          </dd>
        </div>
      </dl>
    </section>
  `,
})
export class BatchSummaryCardComponent {
  @Input({ required: true }) rows: readonly SummaryRow[] = [];
  @Input() title: string = S.BATCH_SUMMARY;
  @Input() icon = 'stacks';
  @Input() plainHead = false;
  readonly S = S;
  readonly copied = signal(false);

  copy(value: string): void {
    void navigator.clipboard?.writeText(value).then(() => this.copied.set(true));
  }
}
