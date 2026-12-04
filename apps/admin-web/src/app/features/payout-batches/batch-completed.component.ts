/**
 * Create Payout Batch, step 5 "Completed" (design 43). MOCK DATA via the wizard store; the batch
 * report is built client-side as CSV (the API has no batch report endpoint — spec gap 1 in
 * PayoutBatchesService).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BatchStepperComponent, BatchSummaryCardComponent, type SummaryRow } from './batch-wizard-parts.component';
import {
  duesMeta,
  farmerRoute,
  filterFarmers,
  formatDateTime,
  formatPaise,
  formatRupees,
  type BatchFarmer,
} from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { FARMER_BADGE, batchReportCsv, downloadCsv } from './payout-batches.ui';

@Component({
  selector: 'tohfa-batch-completed',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, BatchStepperComponent, BatchSummaryCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .search-head { padding: var(--space-10) var(--space-16); background: var(--tohfa-amber-tint); }
      .search-head .tohfa-input { background: transparent; border: none; font-weight: var(--fw-bold); }
      .search-head .search > .icon { color: var(--tohfa-brown); }
      .meta-row { padding: var(--space-8) var(--space-16) 0; }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.BATCH_TITLE }}</h1>
        <p class="page-subtitle">{{ S.TRACK_SUBTITLE }}</p>
      </div>
    </header>

    <section class="card hero" role="status">
      <span class="hero-icon ok" aria-hidden="true"><span class="material-symbols-outlined icon">workspace_premium</span></span>
      <div>
        <h2>{{ S.COMPLETED_TITLE }}</h2>
        <p>{{ S.COMPLETED_TEXT }}</p>
      </div>
    </section>

    <tohfa-batch-stepper [step]="5" [completeAll]="true" />

    <div class="split wide-right">
      <tohfa-batch-summary-card [rows]="summaryRows()" />

      <section class="card">
        <div class="search-head">
          <div class="search">
            <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
            <label class="visually-hidden" for="pb-done-search">{{ S.SEARCH_FARMERS_LABEL }}</label>
            <input id="pb-done-search" type="search" class="tohfa-input" [placeholder]="S.SEARCH_FARMERS" [ngModel]="query()" (ngModelChange)="query.set($event ?? '')" />
          </div>
        </div>
        <p class="meta meta-row">{{ meta() }}</p>
        <div class="list-head"><span>{{ S.FARMER_DETAILS_UPPER }}</span><span>{{ S.AMOUNT_STATUS_UPPER }}</span></div>
        <ul class="farmer-list">
          <li *ngFor="let f of farmers()">
            <a class="farmer-item" [routerLink]="link(f)" [attr.aria-label]="S.openFarmer(f.farmerName)">
              <span class="material-symbols-outlined icon person" aria-hidden="true">person</span>
              <span class="who">
                <span class="name">{{ f.farmerName }}</span>
                <span class="sub">{{ S.codeAndPo(f.farmerCode, f.purchaseOrder) }}</span>
              </span>
              <span class="amount">
                <strong>{{ money(f) }}</strong>
                <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(f).cls">
                  <span *ngIf="badge(f).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ S.FARMER_STATUS[f.status] }}
                </span>
              </span>
              <span class="material-symbols-outlined chev" aria-hidden="true">chevron_right</span>
            </a>
          </li>
        </ul>
        <p class="empty" *ngIf="farmers().length === 0">{{ S.FARMERS_EMPTY }}</p>
      </section>
    </div>

    <p class="tohfa-banner tohfa-banner-success" role="status">
      <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ S.allCompleted(store.summary().selectedFarmers) }}
    </p>

    <div class="actions-bar end">
      <div class="group">
        <button type="button" class="tohfa-btn btn-outline" (click)="backToDues()">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_DUES }}
        </button>
        <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="download()">
          <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.DOWNLOAD_REPORT }}
        </button>
      </div>
    </div>
  `,
})
export class BatchCompletedComponent implements OnInit {
  readonly store = inject(PayoutBatchesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly S = S;
  readonly query = signal('');
  readonly meta = signal('');

  readonly farmers = computed(() => filterFarmers(this.store.farmers(), this.query()));

  readonly summaryRows = computed<SummaryRow[]>(() => {
    const s = this.store.summary();
    const all = this.store.farmers();
    return [
      { label: S.SUM_BATCH_ID, value: this.store.batchNumber, copy: true },
      { label: S.SUM_SUBMITTED, value: formatDateTime(this.store.submittedAt()) },
      { label: S.SUM_SELECTED, value: String(s.selectedFarmers), accent: true },
      { label: S.SUM_TOTAL, value: formatPaise(s.totalPaise) },
      { label: S.SUM_REQUIRES_SA, value: String(s.requiresSa) },
      { label: S.SUM_DIRECT, value: String(s.direct) },
      { label: S.SUM_COMPLETED, value: String(all.filter((f) => f.status === 'COMPLETED').length), accent: true },
      { label: S.SUM_FAILED, value: String(all.filter((f) => f.status === 'FAILED').length) },
    ];
  });

  ngOnInit(): void {
    if (this.store.stage() !== 'COMPLETED') {
      void this.router.navigate(['/payouts/batches/new']);
      return;
    }
    this.store
      .dues()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        const m = duesMeta(rows);
        this.meta.set(S.duesMeta(m.payouts, m.unrequested));
      });
  }

  money(f: BatchFarmer): string {
    return formatRupees(f.amount);
  }

  badge(f: BatchFarmer): { cls: string; icon: string | null } {
    return FARMER_BADGE[f.status];
  }

  link(f: BatchFarmer): string[] {
    return [...farmerRoute(f)];
  }

  backToDues(): void {
    void this.router.navigate(['/payouts/dues']);
  }

  download(): void {
    downloadCsv(S.batchReportFile(this.store.batchNumber), batchReportCsv(this.store.farmers()));
  }
}
