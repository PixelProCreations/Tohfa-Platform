/**
 * Create Payout Batch, step 4 "Processing" (design 42, SA-M11-S18). MOCK DATA via the wizard store.
 *
 * Design 42 draws no control to move on; in the real system the gateway callbacks settle each
 * payout. The mock adds one "Refresh Status" action that settles the batch and opens step 5.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { BatchStepperComponent, BatchSummaryCardComponent, type SummaryRow } from './batch-wizard-parts.component';
import { formatDateTime, formatPaise, formatRupees, type BatchFarmer } from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { ROUTE_BADGE } from './payout-batches.ui';

@Component({
  selector: 'tohfa-batch-processing',
  standalone: true,
  imports: [CommonModule, RouterLink, BatchStepperComponent, BatchSummaryCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [PAYOUT_BATCH_STYLES],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.BATCH_TITLE }}</h1>
        <p class="page-subtitle">{{ S.TRACK_SUBTITLE }}</p>
      </div>
    </header>

    <section class="card hero" role="status">
      <span class="hero-icon amber" aria-hidden="true"><span class="material-symbols-outlined icon">send</span></span>
      <div>
        <h2>{{ S.PROCESSING_TITLE }}</h2>
        <p>{{ S.PROCESSING_TEXT }}</p>
      </div>
    </section>

    <tohfa-batch-stepper [step]="4" />

    <div class="split wide-right">
      <tohfa-batch-summary-card [rows]="summaryRows()" />

      <section class="card">
        <h2 class="card-head">
          <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">groups</span>{{ S.FARMER_DETAILS }}</span>
          <span>{{ S.AMOUNT_STATUS }}</span>
        </h2>
        <ul class="farmer-list">
          <li *ngFor="let f of store.farmers()">
            <a class="farmer-item" [routerLink]="link(f)" [attr.aria-label]="S.openFarmer(f.farmerName)">
              <span class="material-symbols-outlined icon person" aria-hidden="true">person</span>
              <span class="who">
                <span class="name">{{ f.farmerName }}</span>
                <span class="sub">{{ S.codeAndPo(f.farmerCode, f.purchaseOrder) }}</span>
              </span>
              <span class="amount">
                <strong>{{ money(f) }}</strong>
                <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(f).cls">
                  <span *ngIf="badge(f).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ S.ROUTE[f.route] }}
                </span>
              </span>
              <span class="material-symbols-outlined chev" aria-hidden="true">chevron_right</span>
            </a>
          </li>
        </ul>
      </section>
    </div>

    <div class="actions-bar">
      <button type="button" class="tohfa-btn btn-outline-amber" (click)="backToDues()">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_DUES }}
      </button>
      <button type="button" class="tohfa-btn tohfa-btn-primary" [title]="S.REFRESH_HINT" (click)="refresh()">
        <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.REFRESH_STATUS }}
      </button>
    </div>
  `,
})
export class BatchProcessingComponent implements OnInit {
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

  ngOnInit(): void {
    if (this.store.stage() !== 'PROCESSING') void this.router.navigate(['/payouts/batches/new']);
  }

  money(f: BatchFarmer): string {
    return formatRupees(f.amount);
  }

  badge(f: BatchFarmer): { cls: string; icon: string | null } {
    return ROUTE_BADGE[f.route];
  }

  link(f: BatchFarmer): string[] {
    return f.route === 'SA_APPROVAL_REQUIRED' ? ['/payouts/request', f.payoutId, 'review'] : ['/payouts/request', f.payoutId];
  }

  backToDues(): void {
    void this.router.navigate(['/payouts/dues']);
  }

  refresh(): void {
    this.store.complete();
    void this.router.navigate(['/payouts/batches/new/completed']);
  }
}
