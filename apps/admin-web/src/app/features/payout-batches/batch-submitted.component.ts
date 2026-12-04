/**
 * Create Payout Batch, step 3 "Submission" success (design 41, SA-M11-S17). MOCK DATA via the
 * wizard store in PayoutBatchesService.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { BatchStepperComponent, BatchSummaryCardComponent, type SummaryRow } from './batch-wizard-parts.component';
import { formatDateTime, formatPaise } from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';

@Component({
  selector: 'tohfa-batch-submitted',
  standalone: true,
  imports: [CommonModule, BatchStepperComponent, BatchSummaryCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .next p.lead { margin: 0; padding: var(--space-12) var(--space-16) 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }
      .queues { display: flex; flex-direction: column; gap: var(--space-10); margin: 0; padding: var(--space-12) var(--space-16); list-style: none; }
      .queue {
        display: flex; align-items: center; gap: var(--space-12); padding: var(--space-12);
        border: var(--border-card); border-radius: var(--r-md);
      }
      .queue .q-icon { flex: none; display: inline-flex; padding: var(--space-6); border-radius: var(--r-circle); }
      .queue .q-text { flex: 1 1 auto; }
      .queue strong { display: block; font-size: var(--fs-cell); }
      .queue small { font-size: var(--fs-badge); color: var(--tohfa-slate); }
      .note {
        display: flex; align-items: center; gap: var(--space-6); margin: 0 var(--space-16) var(--space-16);
        padding: var(--space-10) var(--space-12); border-radius: var(--r-md);
        background: var(--tohfa-amber-tint); color: var(--tohfa-brown); font-size: var(--fs-badge); font-weight: var(--fw-semi);
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.BATCH_TITLE }}</h1>
        <p class="page-subtitle">{{ S.SUBMITTED_SUBTITLE }}</p>
      </div>
    </header>

    <section class="card hero" role="status">
      <span class="hero-icon ok" aria-hidden="true"><span class="material-symbols-outlined icon">check</span></span>
      <div>
        <h2>{{ S.SUBMITTED_TITLE }}</h2>
        <p>{{ S.SUBMITTED_TEXT }}</p>
      </div>
    </section>

    <tohfa-batch-stepper [step]="3" />

    <div class="split">
      <div class="stack">
        <tohfa-batch-summary-card [rows]="summaryRows()" />
        <tohfa-batch-summary-card [rows]="submissionRows" [title]="S.SUBMISSION_DETAILS" icon="account_balance" />
      </div>

      <section class="card next">
        <h2 class="card-head">
          <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">hourglass_top</span>{{ S.NEXT_TITLE }}</span>
        </h2>
        <p class="lead">{{ S.NEXT_TEXT }}</p>
        <ul class="queues">
          <li class="queue">
            <span class="q-icon tone-ok" aria-hidden="true"><span class="material-symbols-outlined icon">check_circle</span></span>
            <span class="q-text"><strong>{{ S.DIRECT_TITLE }}</strong><small>{{ S.DIRECT_TEXT }}</small></span>
            <span class="tohfa-badge tohfa-badge-sm tohfa-badge-success">{{ S.payouts(store.summary().direct) }}</span>
          </li>
          <li class="queue">
            <span class="q-icon tone-warn" aria-hidden="true"><span class="material-symbols-outlined icon">hourglass_top</span></span>
            <span class="q-text"><strong>{{ S.AWAITING_TITLE }}</strong><small>{{ S.AWAITING_TEXT }}</small></span>
            <span class="tohfa-badge tohfa-badge-sm tohfa-badge-warning">{{ S.payouts(store.summary().requiresSa) }}</span>
          </li>
        </ul>
        <p class="note"><span class="material-symbols-outlined icon" aria-hidden="true">info</span>{{ S.TRACKED_NOTE }}</p>
      </section>
    </div>

    <div class="actions-bar">
      <button type="button" class="tohfa-btn btn-outline-amber" (click)="backToDues()">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_DUES }}
      </button>
      <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="process()">
        {{ S.PROCESS_PAYOUT }}<span class="material-symbols-outlined icon" aria-hidden="true">arrow_forward</span>
      </button>
    </div>
  `,
})
export class BatchSubmittedComponent implements OnInit {
  readonly store = inject(PayoutBatchesService);
  private readonly router = inject(Router);
  readonly S = S;

  readonly summaryRows = computed<SummaryRow[]>(() => {
    const s = this.store.summary();
    return [
      { label: S.SUM_BATCH_ID, value: this.store.batchNumber, copy: true },
      { label: S.SUM_SUBMITTED, value: formatDateTime(this.store.submittedAt()) },
      { label: S.SUM_SELECTED, value: String(s.selectedFarmers) },
      { label: S.SUM_TOTAL, value: formatPaise(s.totalPaise) },
      { label: S.SUM_REQUIRES_SA, value: String(s.requiresSa) },
      { label: S.SUM_DIRECT, value: String(s.direct) },
    ];
  });

  readonly submissionRows: readonly SummaryRow[] = [
    { label: S.SUB_METHOD, value: S.METHOD[this.store.payoutAccount.method] },
    { label: S.SUB_SOURCE, value: this.store.payoutAccount.accountNumberMask },
    { label: S.SUB_BY, value: this.store.submittedBy },
  ];

  ngOnInit(): void {
    if (this.store.stage() !== 'SUBMITTED') void this.router.navigate(['/payouts/batches/new']);
  }

  backToDues(): void {
    void this.router.navigate(['/payouts/dues']);
  }

  process(): void {
    this.store.process();
    void this.router.navigate(['/payouts/batches/new/processing']);
  }
}
