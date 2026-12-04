/**
 * Create Payout Batch, step 2 "Review & Confirm" (design 40, SA-M11-S16).
 *
 * Reads the selection from the wizard store. "Continue to Submission" stays disabled until the
 * reviewer ticks the confirmation; submitting stamps the batch in the in-memory store (MOCK DATA —
 * the real call is one `POST /admin/payouts` per payout, see PayoutBatchesService).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  BatchKpisComponent,
  BatchStepperComponent,
  BatchSummaryCardComponent,
  type SummaryRow,
  type WizardKpi,
} from './batch-wizard-parts.component';
import { eligibleKpis, formatPaise, formatRupees, type EligiblePayout, type PayoutRoute } from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { ROUTE_BADGE } from './payout-batches.ui';

/** Rows shown before "View all" (design 40 shows six). */
const PREVIEW_ROWS = 6;

@Component({
  selector: 'tohfa-batch-review',
  standalone: true,
  imports: [CommonModule, RouterLink, DataTableComponent, DataTableCellDirective, BatchKpisComponent, BatchStepperComponent, BatchSummaryCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .expander {
        display: flex; justify-content: center; padding: var(--space-10);
        border-top: var(--border-divider);
      }
      .expander button {
        display: inline-flex; align-items: center; gap: var(--space-4); padding: 0; border: none;
        background: transparent; color: var(--tohfa-amber-active); font-family: var(--font);
        font-size: var(--fs-dense); font-weight: var(--fw-semi); cursor: pointer;
      }
      .confirm {
        display: flex; align-items: center; gap: var(--space-8); padding: var(--space-12) var(--space-16);
        background: var(--tohfa-amber-tint); border-radius: var(--r-md);
        font-size: var(--fs-dense); font-weight: var(--fw-semi); cursor: pointer;
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.BATCH_TITLE }}</h1>
        <p class="page-subtitle">{{ S.REVIEW_SUBTITLE }}</p>
      </div>
    </header>

    <tohfa-batch-kpis [kpis]="kpis()" />
    <tohfa-batch-stepper [step]="2" />

    <div class="split wide-left">
      <div class="stack">
        <section class="card">
          <h2 class="card-head">
            <span class="title"><span class="material-symbols-outlined icon" aria-hidden="true">groups</span>{{ S.selectedFarmers(count()) }}</span>
          </h2>
          <tohfa-data-table [columns]="columns" [embedded]="true" [rows]="shown()" [total]="shown().length" [pageSize]="shown().length || 1">
            <ng-template tohfaCell="farmerName" let-row>
              <span class="farmer"><span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ row.farmerName }}</span>
            </ng-template>
            <ng-template tohfaCell="farmerCode" let-row><span class="muted">{{ S.codeAndPo(text(row.farmerCode), text(row.purchaseOrder)) }}</span></ng-template>
            <ng-template tohfaCell="bankAccountMask" let-row><span class="muted">{{ S.accountNo(text(row.bankAccountMask)) }}</span></ng-template>
            <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row.amount) }}</span></ng-template>
            <ng-template tohfaCell="verified" let-row>
              <span class="tohfa-badge tohfa-badge-sm tohfa-badge-success">
                <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ S.VERIFICATION.BANK_VERIFIED }}
              </span>
            </ng-template>
            <ng-template tohfaCell="route" let-row>
              <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row.route).cls">
                <span *ngIf="badge(row.route).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ routeLabel(row.route) }}
              </span>
            </ng-template>
            <ng-template tohfaCell="id" let-row>
              <a class="row-btn" [routerLink]="link(row)" [attr.aria-label]="S.openFarmer(text(row.farmerName))">
                <span class="material-symbols-outlined icon" aria-hidden="true">chevron_right</span>
              </a>
            </ng-template>
          </tohfa-data-table>
          <div class="expander" *ngIf="count() > preview">
            <button type="button" [attr.aria-expanded]="expanded()" (click)="toggleExpanded()">
              {{ expanded() ? S.SHOW_FEWER : S.viewAll(count()) }}
              <span class="material-symbols-outlined icon" aria-hidden="true">{{ expanded() ? 'expand_less' : 'expand_more' }}</span>
            </button>
          </div>
        </section>

        <label class="confirm">
          <input type="checkbox" class="tohfa-checkbox" [checked]="store.reviewed()" (change)="store.reviewed.set(!store.reviewed())" />
          {{ S.REVIEW_CONFIRM }}
        </label>
      </div>

      <div class="stack">
        <tohfa-batch-summary-card [rows]="summaryRows()" [plainHead]="true" />
        <tohfa-batch-summary-card [rows]="accountRows" [title]="S.PAYOUT_ACCOUNT" icon="account_balance" />
      </div>
    </div>

    <div class="actions-bar">
      <button type="button" class="tohfa-btn btn-outline" (click)="back()">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK }}
      </button>
      <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="!store.reviewed()" (click)="submit()">
        {{ S.CONTINUE_SUBMISSION }}<span class="material-symbols-outlined icon" aria-hidden="true">arrow_forward</span>
      </button>
    </div>
  `,
})
export class BatchReviewComponent implements OnInit {
  readonly store = inject(PayoutBatchesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly preview = PREVIEW_ROWS;
  readonly expanded = signal(false);
  readonly eligible = signal<readonly EligiblePayout[]>([]);

  readonly count = computed(() => this.store.selected().length);
  readonly shown = computed<Row[]>(() => (this.expanded() ? this.store.selected() : this.store.selected().slice(0, PREVIEW_ROWS)));

  readonly kpis = computed<WizardKpi[]>(() => {
    const k = eligibleKpis(this.eligible());
    return [
      { icon: 'groups', label: S.KPI_ELIGIBLE, value: String(k.eligibleFarmers), tone: 'ok' },
      { icon: 'payments', label: S.KPI_TOTAL_PAYABLE, value: formatPaise(k.totalPayablePaise), tone: 'amber' },
      { icon: 'hourglass_top', label: S.KPI_NEEDS_SA, value: String(k.needsSa), tone: 'warn' },
      { icon: 'block', label: S.KPI_NOT_ELIGIBLE, value: String(k.notEligible), tone: 'err' },
    ];
  });

  readonly summaryRows = computed<SummaryRow[]>(() => {
    const s = this.store.summary();
    return [
      { label: S.SUM_BATCH_ID, value: this.store.batchNumber, copy: true },
      { label: S.SUM_SELECTED, value: String(s.selectedFarmers) },
      { label: S.SUM_TOTAL_CAP, value: formatPaise(s.totalPaise) },
      { label: S.SUM_REQUIRES_SA, value: String(s.requiresSa) },
      { label: S.SUM_DIRECT, value: String(s.direct) },
    ];
  });

  readonly accountRows: readonly SummaryRow[] = [
    { label: S.ACC_NAME, value: this.store.payoutAccount.accountName },
    { label: S.ACC_NUMBER, value: this.store.payoutAccount.accountNumberMask },
    { label: S.ACC_STATUS, value: S.VERIFIED },
    { label: S.ACC_METHOD, value: S.METHOD[this.store.payoutAccount.method] },
  ];

  readonly columns: readonly Column[] = [
    { key: 'farmerName', header: S.COL_FARMER_CAP },
    { key: 'farmerCode', header: S.COL_FARMER_PO },
    { key: 'bankAccountMask', header: S.COL_BANK_ACCOUNT },
    { key: 'amount', header: S.COL_AMOUNT },
    { key: 'verified', header: S.COL_VERIFICATION },
    { key: 'route', header: S.COL_PAYOUT_ROUTE },
    { key: 'id', header: '' },
  ];

  ngOnInit(): void {
    if (this.store.stage() !== 'DRAFT' || this.count() === 0) {
      void this.router.navigate(['/payouts/batches/new']);
      return;
    }
    this.store.eligible().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((rows) => this.eligible.set(rows));
  }

  toggleExpanded(): void {
    this.expanded.update((e) => !e);
  }

  back(): void {
    void this.router.navigate(['/payouts/batches/new']);
  }

  submit(): void {
    this.store.submit();
    if (this.store.stage() === 'SUBMITTED') void this.router.navigate(['/payouts/batches/new/submitted']);
  }

  link(row: Row): string[] {
    const id = this.text(row['id']);
    return row['route'] === 'SA_APPROVAL_REQUIRED' ? ['/payouts/request', id, 'review'] : ['/payouts/request', id];
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  money(value: unknown): string {
    return formatRupees(value as EligiblePayout['amount']);
  }

  badge(route: unknown): { cls: string; icon: string | null } {
    return ROUTE_BADGE[route as PayoutRoute] ?? ROUTE_BADGE.READY_FOR_PAYMENT;
  }

  routeLabel(route: unknown): string {
    return S.ROUTE[route as PayoutRoute] ?? this.text(route);
  }
}
