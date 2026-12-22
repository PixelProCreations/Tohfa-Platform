/**
 * Accounts & Finance → Purchase Dues & Payouts (design 57, SA-M11-S08/S09).
 *
 * MOCK DATA via PayoutBatchesService (features/payout-batches) — the screen used to call
 * `GET /admin/payouts/dues` directly; that service's header names the endpoints to reconnect.
 * Each row's chevron opens the payout screen for its status (route contract in
 * payout-batches.logic `dueRoute`); the bulk row opens its batch. Filtering is convenience only.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  EMPTY_DUE_FILTER,
  dueRoute,
  duesMeta,
  filterDues,
  formatRupees,
  type DueFilter,
  type DueRow,
  type DueStatus,
} from '../payout-batches/payout-batches.logic';
import { PayoutBatchesService } from '../payout-batches/payout-batches.service';
import { PAYOUT_BATCH_STYLES } from '../payout-batches/payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from '../payout-batches/payout-batches.strings';
import { DUE_BADGE } from '../payout-batches/payout-batches.ui';

const STATUSES: readonly DueStatus[] = ['READY_FOR_PAYMENT', 'SA_APPROVAL_REQUIRED', 'INDIVIDUAL_PAYMENT', 'BULK_PROCESSING', 'FAILED'];

interface Kpi {
  icon: string;
  label: string;
  value: string;
  tone: 'amber' | 'ok' | 'warn' | 'err';
}

@Component({
  selector: 'tohfa-payouts',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      :host { min-width: 0; max-width: 100%; }
      .kpis, .toolbar, .search { min-width: 0; }
      .search { flex: 1 1 0; }
      .farmer { max-width: 100%; }
      .badges { max-width: 100%; }
      .payout-id { font-weight: var(--fw-xbold); }
      .farmer .icon { color: var(--tohfa-amber); }
      .code { color: var(--tohfa-slate); }
      .po { color: var(--tohfa-brown); }
      .actions-bar.end { margin-top: var(--space-4); }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.DUES_TITLE }}</h1>
        <p class="page-subtitle">{{ S.DUES_SUBTITLE }}</p>
      </div>
      <a class="tohfa-btn tohfa-btn-secondary" style="margin-left: auto; text-decoration: none;" routerLink="/payouts">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
      </a>
    </header>

    <ul class="kpis" [attr.aria-label]="S.DUES_KPI_REGION">
      <li class="kpi tinted" *ngFor="let k of kpis()" [ngClass]="'tone-' + k.tone">
        <span class="kpi-head">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ k.icon }}</span>
          <span class="kpi-label">{{ k.label }}</span>
        </span>
        <span class="kpi-value">{{ k.value }}</span>
      </li>
    </ul>

    <div class="toolbar">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="pb-dues-search">{{ S.SEARCH_DUES }}</label>
        <input id="pb-dues-search" type="search" class="tohfa-input" [placeholder]="S.SEARCH_PLACEHOLDER" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event ?? '' })" />
      </div>
      <div class="popover-wrap">
        <button type="button" class="chip-btn" [attr.aria-expanded]="filterOpen()" (click)="toggleFilter($event)">
          <span class="material-symbols-outlined icon" aria-hidden="true">filter_list</span>{{ S.FILTERS }}
        </button>
        <div class="popover" *ngIf="filterOpen()" (click)="$event.stopPropagation()">
          <label>
            {{ S.STATUS_LABEL }}
            <select class="tohfa-input" [ngModel]="filter().status" (ngModelChange)="patch({ status: $event })">
              <option value="">{{ S.ALL_STATUSES }}</option>
              <option *ngFor="let s of statuses" [value]="s">{{ statusOption(s) }}</option>
            </select>
          </label>
          <label class="inline">
            <input type="checkbox" class="tohfa-checkbox" [checked]="filter().unrequestedOnly" (change)="patch({ unrequestedOnly: !filter().unrequestedOnly })" />
            {{ S.UNREQUESTED_ONLY }}
          </label>
          <div class="popover-actions">
            <button type="button" class="tohfa-btn btn-outline btn-small" (click)="reset()">{{ S.CLEAR }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary btn-small" (click)="filterOpen.set(false)">{{ S.DONE }}</button>
          </div>
        </div>
      </div>
      <span class="meta">{{ meta() }}</span>
    </div>

    <tohfa-data-table [columns]="columns" [headerTint]="true" [fixedLayout]="true" [rows]="rows()" [total]="rows().length" [pageSize]="rows().length || 1" [emptyMessage]="S.DUES_EMPTY">
      <ng-template tohfaCell="id" let-row><span class="payout-id">{{ row.id }}</span></ng-template>
      <ng-template tohfaCell="farmerName" let-row>
        <span class="farmer" *ngIf="row.kind === 'SINGLE'; else bulk">
          <span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ row.farmerName }}
        </span>
        <ng-template #bulk>
          <span class="farmer"><span class="material-symbols-outlined icon" aria-hidden="true">stacks</span>{{ S.NONE }}</span>
        </ng-template>
      </ng-template>
      <ng-template tohfaCell="farmerCode" let-row><span class="code">{{ row.farmerCode }}</span></ng-template>
      <ng-template tohfaCell="purchaseOrder" let-row><span class="po">{{ row.purchaseOrder }}</span></ng-template>
      <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row) }}</span></ng-template>
      <ng-template tohfaCell="bankVerification" let-row>
        <span *ngIf="row.bankVerification; else noVerification" class="tohfa-badge tohfa-badge-sm tohfa-badge-success">
          <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ verification(row) }}
        </span>
        <ng-template #noVerification><span class="muted">{{ S.NONE }}</span></ng-template>
      </ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="badges">
          <span *ngIf="row.kind === 'BULK'" class="tohfa-badge tohfa-badge-sm tohfa-badge-info">{{ S.BULK_PAYMENT }}</span>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row).cls">
            <span *ngIf="badge(row).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ statusLabel(row) }}
          </span>
          <span *ngIf="!row.requested" class="tohfa-badge tohfa-badge-sm tohfa-badge-amber-tint">{{ S.NOT_YET_PAYOUT }}</span>
        </span>
      </ng-template>
      <ng-template tohfaCell="action" let-row>
        <a class="row-btn" [routerLink]="link(row)" [attr.aria-label]="S.openPayout(text(row.id))">
          <span class="material-symbols-outlined icon" aria-hidden="true">chevron_right</span>
        </a>
      </ng-template>
    </tohfa-data-table>

    <div class="actions-bar end" *ngIf="canCreate">
      <a class="tohfa-btn tohfa-btn-primary" routerLink="/payouts/batches/new">
        <span class="material-symbols-outlined icon" aria-hidden="true">payments</span>{{ S.CREATE_BATCH }}
      </a>
    </div>
  `,
})
export class PayoutsComponent implements OnInit {
  private readonly store = inject(PayoutBatchesService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly statuses = STATUSES;
  // UI gating only; the API re-checks. rbac.json has no batch-create code (spec gap), so the
  // closest existing one — initiating a farmer payout — is used.
  readonly canCreate = this.rbac.canMutate('payout.farmer.initiate');

  readonly all = signal<readonly DueRow[]>([]);
  readonly filter = signal<DueFilter>(EMPTY_DUE_FILTER);
  readonly filterOpen = signal(false);
  readonly kpis = signal<Kpi[]>([]);

  readonly rows = computed<Row[]>(() => filterDues(this.all(), this.filter()));
  readonly meta = computed(() => {
    const m = duesMeta(this.all());
    return S.duesMeta(m.payouts, m.unrequested);
  });

  readonly columns: readonly Column[] = [
    { key: 'id', header: S.COL_PAYOUT_ID, width: '9%' },
    { key: 'farmerName', header: S.COL_FARMER, width: '17%' },
    { key: 'farmerCode', header: S.COL_FARMER_ID, width: '12%' },
    { key: 'purchaseOrder', header: S.COL_PURCHASE_ORDER, width: '14%' },
    { key: 'amount', header: S.COL_AMOUNT, width: '10%' },
    { key: 'bankVerification', header: S.COL_BANK_VERIFICATION, width: '14%' },
    { key: 'status', header: S.COL_APPROVAL_STATUS, width: '18%' },
    { key: 'action', header: S.COL_ACTION, width: '6%' },
  ];

  ngOnInit(): void {
    this.store.dues().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((rows) => this.all.set(rows));
    this.store
      .duesSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) =>
        this.kpis.set([
          // Design 57 prints the first tile with paise and the others without.
          { icon: 'payments', label: S.KPI_OUTSTANDING, value: formatRupees(s.totalOutstanding, true), tone: 'amber' },
          { icon: 'check_circle', label: S.KPI_READY, value: formatRupees(s.readyForPayment), tone: 'ok' },
          { icon: 'hourglass_top', label: S.KPI_AWAITING_SA, value: formatRupees(s.awaitingSaApproval), tone: 'warn' },
          { icon: 'sync', label: S.KPI_PROCESSING, value: formatRupees(s.processing), tone: 'err' },
        ]),
      );
  }

  @HostListener('document:click')
  closePopover(): void {
    this.filterOpen.set(false);
  }

  toggleFilter(event: Event): void {
    event.stopPropagation();
    this.filterOpen.update((o) => !o);
  }

  patch(p: Partial<DueFilter>): void {
    this.filter.update((f) => ({ ...f, ...p }));
  }

  reset(): void {
    this.filter.update((f) => ({ ...EMPTY_DUE_FILTER, query: f.query }));
  }

  private due(r: Row): DueRow {
    return r as DueRow;
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  money(r: Row): string {
    return formatRupees(this.due(r).amount);
  }

  verification(r: Row): string {
    const v = this.due(r).bankVerification;
    return v === null ? S.NONE : S.VERIFICATION[v];
  }

  badge(r: Row): { cls: string; icon: string | null } {
    return DUE_BADGE[this.due(r).status];
  }

  statusLabel(r: Row): string {
    return S.DUE_STATUS[this.due(r).status];
  }

  statusOption(s: DueStatus): string {
    return s === 'BULK_PROCESSING' ? S.BULK_PAYMENT : S.DUE_STATUS[s];
  }

  link(r: Row): string[] {
    return [...dueRoute(this.due(r))];
  }
}
