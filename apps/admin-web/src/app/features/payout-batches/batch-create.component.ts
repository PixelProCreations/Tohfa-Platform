/**
 * Accounts & Finance → Create Payout Batch, step 1 "Select Farmers" (design 39, SA-M11-S15).
 *
 * MOCK DATA via PayoutBatchesService; the selection lives in the service's in-memory wizard store so
 * steps 2–5 see it. The Batch Summary updates live from the ticked rows. Whether a payout needs
 * Super Admin approval is the server's decision (BR-31); the route chip shows what it said.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  DataTableCellDirective,
  DataTableComponent,
  DataTableHeaderDirective,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import {
  BatchKpisComponent,
  BatchStepperComponent,
  BatchSummaryCardComponent,
  type SummaryRow,
  type WizardKpi,
} from './batch-wizard-parts.component';
import {
  duesMeta,
  eligibleKpis,
  filterEligible,
  formatPaise,
  formatRupees,
  toggleAll,
  toggleSelection,
  type EligiblePayout,
  type PayoutRoute,
} from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { ROUTE_BADGE } from './payout-batches.ui';

@Component({
  selector: 'tohfa-batch-create',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DataTableComponent,
    DataTableCellDirective,
    DataTableHeaderDirective,
    BatchKpisComponent,
    BatchStepperComponent,
    BatchSummaryCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .scroll { max-height: calc(var(--space-32) * 11); overflow-y: auto; border-radius: var(--r-card); }
      .pick { display: inline-flex; flex-direction: column; }
      .pick .strong { font-size: var(--fs-cell); }
      .hint { margin: 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.CREATE_TITLE }}</h1>
        <p class="page-subtitle">{{ S.CREATE_SUBTITLE }}</p>
      </div>
    </header>

    <tohfa-batch-kpis [kpis]="kpis()" />
    <tohfa-batch-stepper [step]="1" />

    <div class="split wide-left">
      <div class="stack">
        <div class="toolbar">
          <div class="search popover-wrap">
            <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
            <label class="visually-hidden" for="pb-eligible-search">{{ S.SEARCH_ELIGIBLE }}</label>
            <input
              id="pb-eligible-search"
              type="search"
              class="tohfa-input"
              [placeholder]="S.SEARCH_PLACEHOLDER"
              [ngModel]="query()"
              (ngModelChange)="query.set($event ?? '')"
            />
            <button type="button" class="trailing" [attr.aria-label]="S.ROUTE_FILTER" [attr.aria-expanded]="filterOpen()" (click)="toggleFilter($event)">
              <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
            </button>
            <div class="popover" *ngIf="filterOpen()" (click)="$event.stopPropagation()">
              <label>
                {{ S.ROUTE_FILTER }}
                <select class="tohfa-input" [ngModel]="route()" (ngModelChange)="route.set($event)">
                  <option value="">{{ S.ALL_ROUTES }}</option>
                  <option value="READY_FOR_PAYMENT">{{ S.ROUTE.READY_FOR_PAYMENT }}</option>
                  <option value="SA_APPROVAL_REQUIRED">{{ S.ROUTE.SA_APPROVAL_REQUIRED }}</option>
                </select>
              </label>
            </div>
          </div>
          <span class="meta"><strong>{{ meta() }}</strong></span>
        </div>

        <div class="scroll">
          <tohfa-data-table [columns]="columns" [headerTint]="true" [rows]="rows()" [total]="rows().length" [pageSize]="rows().length || 1" [emptyMessage]="S.ELIGIBLE_EMPTY">
            <ng-template tohfaHeader="pick">
              <input
                type="checkbox"
                class="tohfa-checkbox"
                [attr.aria-label]="S.SELECT_ALL"
                [checked]="allVisibleSelected()"
                [indeterminate]="someVisibleSelected()"
                (change)="selectAll()"
              />
            </ng-template>
            <ng-template tohfaCell="pick" let-row>
              <input type="checkbox" class="tohfa-checkbox" [attr.aria-label]="S.selectPayout(text(row.id))" [checked]="isSelected(row.id)" (change)="toggle(text(row.id))" />
            </ng-template>
            <ng-template tohfaCell="farmerName" let-row>
              <span class="pick">
                <span class="strong">{{ row.id }} · {{ row.farmerName }}</span>
                <span class="sub">{{ row.farmerCode }}</span>
              </span>
            </ng-template>
            <ng-template tohfaCell="purchaseOrder" let-row><span class="link">{{ row.purchaseOrder }}</span></ng-template>
            <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row.amount) }}</span></ng-template>
            <ng-template tohfaCell="route" let-row>
              <span class="badges">
                <span class="tohfa-badge tohfa-badge-sm tohfa-badge-success">
                  <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ S.VERIFICATION.BANK_VERIFIED }}
                </span>
                <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row.route).cls">
                  <span *ngIf="badge(row.route).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ routeLabel(row.route) }}
                </span>
              </span>
            </ng-template>
          </tohfa-data-table>
        </div>
      </div>

      <tohfa-batch-summary-card [rows]="summaryRows()" [plainHead]="true" />
    </div>

    <div class="actions-bar">
      <button type="button" class="tohfa-btn btn-outline-amber" (click)="cancel()">{{ S.CANCEL }}</button>
      <p class="hint" *ngIf="!canContinue()" role="status">{{ S.NOTHING_SELECTED }}</p>
      <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="!canContinue()" (click)="continue()">
        {{ S.CONTINUE_REVIEW }}<span class="material-symbols-outlined icon" aria-hidden="true">arrow_forward</span>
      </button>
    </div>
  `,
})
export class BatchCreateComponent implements OnInit {
  private readonly store = inject(PayoutBatchesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly eligible = signal<readonly EligiblePayout[]>([]);
  readonly query = signal('');
  readonly route = signal<PayoutRoute | ''>('');
  readonly filterOpen = signal(false);
  readonly meta = signal('');

  readonly visible = computed(() => filterEligible(this.eligible(), this.query(), this.route()));
  readonly rows = computed<Row[]>(() => this.visible());
  readonly canContinue = computed(() => this.store.summary().selectedFarmers > 0);
  readonly allVisibleSelected = computed(() => {
    const ids = this.store.selection();
    const v = this.visible();
    return v.length > 0 && v.every((r) => ids.includes(r.id));
  });
  readonly someVisibleSelected = computed(() => !this.allVisibleSelected() && this.visible().some((r) => this.store.selection().includes(r.id)));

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
      { label: S.SUM_SELECTED, value: String(s.selectedFarmers) },
      { label: S.SUM_TOTAL, value: formatPaise(s.totalPaise) },
      { label: S.SUM_REQUIRES_SA, value: String(s.requiresSa) },
      { label: S.SUM_DIRECT, value: String(s.direct) },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'pick', header: S.SELECT_ALL },
    { key: 'farmerName', header: S.COL_PAYOUT_FARMER },
    { key: 'purchaseOrder', header: S.COL_PURCHASE_ORDER },
    { key: 'amount', header: S.COL_AMOUNT },
    { key: 'route', header: S.COL_STATUS },
  ];

  ngOnInit(): void {
    // A finished or in-flight batch is not editable: a finished one starts a fresh draft, an
    // in-flight one returns to its step.
    const stage = this.store.stage();
    if (stage === 'COMPLETED') this.store.reset();
    else if (stage === 'SUBMITTED') void this.router.navigate(['/payouts/batches/new/submitted']);
    else if (stage === 'PROCESSING') void this.router.navigate(['/payouts/batches/new/processing']);

    this.store.eligible().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((rows) => this.eligible.set(rows));
    this.store
      .dues()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        const m = duesMeta(rows);
        this.meta.set(S.duesMeta(m.payouts, m.unrequested));
      });
  }

  @HostListener('document:click')
  closePopover(): void {
    this.filterOpen.set(false);
  }

  toggleFilter(event: Event): void {
    event.stopPropagation();
    this.filterOpen.update((o) => !o);
  }

  isSelected(id: unknown): boolean {
    return this.store.selection().includes(this.text(id));
  }

  toggle(id: string): void {
    this.store.setSelection(toggleSelection(this.store.selection(), id));
  }

  selectAll(): void {
    this.store.setSelection(toggleAll(this.store.selection(), this.visible().map((r) => r.id)));
  }

  cancel(): void {
    this.store.reset();
    void this.router.navigate(['/payouts/dues']);
  }

  continue(): void {
    if (this.canContinue()) void this.router.navigate(['/payouts/batches/new/review']);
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
