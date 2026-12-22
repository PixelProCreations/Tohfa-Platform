/**
 * Accounts & Finance → Transactions (design 60, SA-M11-S06). MOCK DATA via PayoutBatchesService
 * (`GET /admin/payouts` once reconnected; it has no transaction / settlement reference — spec gap 3
 * there). The eye icon opens the payout screen for the row's status; the download icon (settled
 * rows only, as drawn) saves a receipt line as CSV.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  EMPTY_TXN_FILTER,
  filterTxns,
  formatDateRange,
  formatDateTime,
  formatPaise,
  formatRupees,
  pageRange,
  pageRows,
  toCsv,
  txnCounts,
  txnRoute,
  txnTotals,
  type PaymentMethod,
  type TxnFilter,
  type TxnRow,
  type TxnTab,
} from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { TXN_BADGE, downloadCsv } from './payout-batches.ui';

const PAGE_SIZE = 8;
const PAGE_WINDOW = 5;
const TABS: readonly TxnTab[] = ['ALL', 'SETTLED', 'PROCESSING', 'AWAITING_APPROVAL', 'FAILED'];
const METHODS: readonly PaymentMethod[] = ['BANK_TRANSFER', 'BANK_TRANSFER_API'];

type ListRow = TxnRow & { no: number };

@Component({
  selector: 'tohfa-payout-transactions',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .section-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: calc(var(--space-6) * -1); }
      .section-head h2 { margin: 0; font-size: var(--fs-card); font-weight: var(--fw-xbold); }
      .section-head .total { font-size: var(--fs-dense); font-weight: var(--fw-bold); color: var(--tohfa-brown); }
      .create-txn { text-decoration: none; }
      .head-actions { margin-left: auto; display: inline-flex; align-items: center; gap: var(--space-10); flex-wrap: wrap; }
      .no { font-weight: var(--fw-bold); }
      .txn { display: inline-flex; flex-direction: column; font-weight: var(--fw-xbold); }
      .method { display: inline-flex; align-items: center; gap: var(--space-4); color: var(--tohfa-ink); }
      .method .icon { font-size: var(--icon-row-action); color: var(--tohfa-brown); }
      .farmer-cell { display: inline-flex; align-items: center; gap: var(--space-6); }
      .farmer-cell > .icon { font-size: var(--icon-row-action); color: var(--tohfa-muted); }
      .farmer-cell .name { display: block; font-weight: var(--fw-bold); color: var(--tohfa-brown); }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">currency_rupee</span></span>
      <div>
        <h1 class="page-title">{{ S.TXN_TITLE }}</h1>
        <p class="page-subtitle">{{ S.TXN_SUBTITLE }}</p>
      </div>
      <div class="head-actions">
        <a class="tohfa-btn tohfa-btn-secondary" style="text-decoration: none;" routerLink="/payouts">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
        </a>
        <a *ngIf="canCreate" class="tohfa-btn tohfa-btn-primary create-txn" routerLink="/payouts/batches/new">
          <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.CREATE_TRANSACTION }}
        </a>
      </div>
    </header>

    <ul class="kpis" [attr.aria-label]="S.TXN_TITLE">
      <li class="kpi tinted" *ngFor="let k of kpis()" [ngClass]="'tone-' + k.tone">
        <span class="kpi-head">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ k.icon }}</span>
          <span class="kpi-label">{{ k.label }}</span>
        </span>
        <span class="kpi-value">{{ k.value }}</span>
      </li>
    </ul>

    <div class="tabs" role="tablist">
      <button
        type="button"
        role="tab"
        class="tohfa-tab-pill"
        *ngFor="let t of tabs"
        [class.active]="filter().tab === t"
        [attr.aria-selected]="filter().tab === t"
        (click)="patch({ tab: t })"
      >
        {{ S.count(S.TXN_TAB[t], counts()[t]) }}
      </button>
    </div>

    <div class="toolbar">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="pb-txn-search">{{ S.TXN_SEARCH_LABEL }}</label>
        <input id="pb-txn-search" type="search" class="tohfa-input" [placeholder]="S.TXN_SEARCH" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event ?? '' })" />
      </div>
      <div class="popover-wrap">
        <button type="button" class="chip-btn" [attr.aria-expanded]="open() === 'date'" (click)="toggle('date', $event)">
          <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ rangeLabel() }}
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </button>
        <div class="popover" *ngIf="open() === 'date'" (click)="$event.stopPropagation()">
          <label>{{ S.DATE_FROM }}<input type="date" class="tohfa-input" [ngModel]="filter().dateFrom" (ngModelChange)="patch({ dateFrom: $event ?? '' })" /></label>
          <label>{{ S.DATE_TO }}<input type="date" class="tohfa-input" [ngModel]="filter().dateTo" (ngModelChange)="patch({ dateTo: $event ?? '' })" /></label>
          <div class="popover-actions">
            <button type="button" class="tohfa-btn btn-outline btn-small" (click)="patch({ dateFrom: '', dateTo: '' })">{{ S.CLEAR }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary btn-small" (click)="open.set(null)">{{ S.DONE }}</button>
          </div>
        </div>
      </div>
      <div class="popover-wrap">
        <button type="button" class="chip-btn" [attr.aria-expanded]="open() === 'filters'" (click)="toggle('filters', $event)">
          <span class="material-symbols-outlined icon" aria-hidden="true">filter_list</span>{{ S.FILTERS }}
        </button>
        <div class="popover" *ngIf="open() === 'filters'" (click)="$event.stopPropagation()">
          <label>
            {{ S.METHOD_LABEL }}
            <select class="tohfa-input" [ngModel]="filter().method" (ngModelChange)="patch({ method: $event })">
              <option value="">{{ S.ALL_METHODS }}</option>
              <option *ngFor="let m of methods" [value]="m">{{ S.METHOD[m] }}</option>
            </select>
          </label>
          <div class="popover-actions">
            <button type="button" class="tohfa-btn btn-outline btn-small" (click)="reset()">{{ S.CLEAR }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary btn-small" (click)="open.set(null)">{{ S.DONE }}</button>
          </div>
        </div>
      </div>
      <button type="button" class="chip-btn square" [attr.aria-label]="S.EXPORT" [title]="S.EXPORT" (click)="exportCsv()">
        <span class="material-symbols-outlined icon" aria-hidden="true">menu</span>
      </button>
    </div>

    <div class="section-head">
      <h2>{{ S.TXN_TITLE }}</h2>
      <span class="total">{{ S.total(filtered().length) }}</span>
    </div>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [ellipsisPager]="true"
      [pageWindowSize]="pageWindow"
      [rows]="rows()"
      [total]="filtered().length"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="S.TXN_EMPTY"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="no" let-row><span class="no">{{ row.no }}</span></ng-template>
      <ng-template tohfaCell="farmerName" let-row>
        <span class="farmer-cell">
          <span class="material-symbols-outlined icon" aria-hidden="true">person</span>
          <span><span class="name">{{ row.farmerName }}</span><span class="sub">{{ row.farmerCode }}</span></span>
        </span>
      </ng-template>
      <ng-template tohfaCell="purchaseOrder" let-row><span class="strong">{{ row.purchaseOrder }}</span></ng-template>
      <ng-template tohfaCell="txnNumber" let-row>
        <span class="txn">{{ row.txnNumber }}<span class="sub">{{ row.settlementRef }}</span></span>
      </ng-template>
      <ng-template tohfaCell="method" let-row>
        <span class="method"><span class="material-symbols-outlined icon" aria-hidden="true">account_balance</span>{{ methodLabel(row) }}</span>
      </ng-template>
      <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row)">{{ statusLabel(row) }}</span>
      </ng-template>
      <ng-template tohfaCell="settledAt" let-row><span class="muted">{{ date(row) }}</span></ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions">
          <a class="row-btn" [routerLink]="link(row)" [attr.aria-label]="S.viewTxn(text(row.txnNumber))">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </a>
          <button *ngIf="row.status === 'SETTLED'" type="button" class="row-btn" [attr.aria-label]="S.downloadTxn(text(row.txnNumber))" (click)="download(row)">
            <span class="material-symbols-outlined icon" aria-hidden="true">download</span>
          </button>
        </span>
      </ng-template>
    </tohfa-data-table>
  `,
})
export class PayoutTransactionsComponent implements OnInit {
  private readonly store = inject(PayoutBatchesService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly rbac = inject(RbacService);

  // UI gating only; the API re-checks (same code as the Create Payout Batch button).
  readonly canCreate = this.rbac.canMutate('payout.farmer.initiate');

  readonly S = S;
  readonly tabs = TABS;
  readonly methods = METHODS;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;

  readonly all = signal<readonly TxnRow[]>([]);
  readonly filter = signal<TxnFilter>(EMPTY_TXN_FILTER);
  readonly page = signal(1);
  readonly open = signal<'date' | 'filters' | null>(null);

  readonly counts = computed(() => txnCounts(this.all()));
  readonly filtered = computed(() => filterTxns(this.all(), this.filter()));
  readonly rows = computed<Row[]>(() => {
    const start = (this.page() - 1) * PAGE_SIZE;
    return pageRows(this.filtered(), this.page(), PAGE_SIZE).map<ListRow>((r, i) => ({ ...r, no: start + i + 1 }));
  });
  readonly footer = computed(() => {
    const r = pageRange(this.page(), PAGE_SIZE, this.filtered().length);
    return S.showingTxns(r.first, r.last, this.filtered().length);
  });
  readonly rangeLabel = computed(() => formatDateRange(this.filter().dateFrom, this.filter().dateTo) || S.DATE_RANGE);

  readonly kpis = computed(() => {
    const t = txnTotals(this.all());
    return [
      { icon: 'payments', label: S.KPI_TOTAL_PAYOUT, value: formatPaise(t.totalPaise), tone: 'amber' },
      { icon: 'check_circle', label: S.KPI_SETTLED, value: formatPaise(t.settledPaise), tone: 'ok' },
      { icon: 'sync', label: S.KPI_PROCESSING_CAP, value: formatPaise(t.processingPaise), tone: 'err' },
      { icon: 'hourglass_top', label: S.KPI_AWAITING, value: formatPaise(t.awaitingPaise), tone: 'warn' },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'no', header: S.COL_NO },
    { key: 'farmerName', header: S.COL_FARMER_FMR },
    { key: 'purchaseOrder', header: S.COL_PURCHASE_ORDER },
    { key: 'txnNumber', header: S.COL_TXN_NO },
    { key: 'method', header: S.COL_PAYMENT_METHOD },
    { key: 'amount', header: S.COL_AMOUNT },
    { key: 'status', header: S.COL_STATUS },
    { key: 'settledAt', header: S.COL_DATE_TIME },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.store.transactions().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((rows) => this.all.set(rows));
  }

  @HostListener('document:click')
  closePopovers(): void {
    this.open.set(null);
  }

  toggle(which: 'date' | 'filters', event: Event): void {
    event.stopPropagation();
    this.open.update((o) => (o === which ? null : which));
  }

  patch(p: Partial<TxnFilter>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.page.set(1);
  }

  reset(): void {
    this.filter.update((f) => ({ ...EMPTY_TXN_FILTER, tab: f.tab }));
    this.page.set(1);
  }

  private row(r: Row): TxnRow {
    return r as TxnRow;
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  money(r: Row): string {
    return formatRupees(this.row(r).amount);
  }

  date(r: Row): string {
    return formatDateTime(this.row(r).settledAt, false);
  }

  methodLabel(r: Row): string {
    return S.METHOD[this.row(r).method];
  }

  badge(r: Row): string {
    return TXN_BADGE[this.row(r).status].cls;
  }

  statusLabel(r: Row): string {
    return S.TXN_STATUS[this.row(r).status];
  }

  link(r: Row): string[] {
    return [...txnRoute(this.row(r))];
  }

  download(r: Row): void {
    const t = this.row(r);
    downloadCsv(S.receiptFile(t.txnNumber), toCsv([[...S.CSV_TXN_HEADER], this.csvRow(t)]));
  }

  exportCsv(): void {
    downloadCsv(S.TXN_FILE, toCsv([[...S.CSV_TXN_HEADER], ...this.filtered().map((t) => this.csvRow(t))]));
  }

  private csvRow(t: TxnRow): string[] {
    return [
      t.farmerName,
      t.farmerCode,
      t.purchaseOrder,
      t.txnNumber,
      t.settlementRef,
      S.METHOD[t.method],
      formatRupees(t.amount, true),
      S.TXN_STATUS[t.status],
      formatDateTime(t.settledAt, false),
    ];
  }
}
