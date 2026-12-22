/**
 * Accounts & Finance → Payout list (design 59, SA-M11-S07). MOCK DATA via PayoutBatchesService.
 *
 * Reading of the design: the KPI tiles and status tabs count payout BATCHES (142), while the table
 * also lists single-farmer payouts (design row 3), giving 286 rows under "All Batches". Status tabs
 * list batches only; "Completed" includes batches drawn as "Settled". Filtering is convenience
 * only — what a role may see is decided server-side.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  EMPTY_BATCH_FILTER,
  batchCounts,
  filterBatches,
  formatDateRange,
  formatDateTime,
  formatRupees,
  pageRange,
  pageRows,
  toCsv,
  type BatchFilter,
  type BatchRow,
  type BatchTab,
  type PaymentMethod,
} from './payout-batches.logic';
import { PayoutBatchesService } from './payout-batches.service';
import { PAYOUT_BATCH_STYLES } from './payout-batches.styles';
import { PAYOUT_BATCHES_STRINGS as S } from './payout-batches.strings';
import { BATCH_BADGE, batchReportCsv, downloadCsv } from './payout-batches.ui';

/** Rows per page and page buttons, as design 59 draws them. */
const PAGE_SIZE = 8;
const PAGE_WINDOW = 5;
const TABS: readonly BatchTab[] = ['ALL', 'COMPLETED', 'PROCESSING', 'AWAITING_APPROVAL', 'FAILED'];
const METHODS: readonly PaymentMethod[] = ['BANK_TRANSFER', 'BANK_TRANSFER_API'];

type ListRow = BatchRow & { no: number };

@Component({
  selector: 'tohfa-payout-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_BATCH_STYLES,
    `
      .kpi-value { margin-top: 0; }
      .kpi-label { font-weight: var(--fw-medium); }
      .section-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: calc(var(--space-6) * -1); }
      .section-head h2 { margin: 0; font-size: var(--fs-card); font-weight: var(--fw-xbold); }
      .section-head .total { font-size: var(--fs-dense); font-weight: var(--fw-bold); color: var(--ok); }
      .batch-id { display: inline-flex; align-items: center; gap: var(--space-6); font-weight: var(--fw-xbold); }
      .batch-id .icon { font-size: var(--icon-row-action); color: var(--tohfa-amber); }
      .batch-id small { font-weight: var(--fw-regular); color: var(--tohfa-muted); font-size: var(--fs-badge); }
      .no { color: var(--tohfa-ink); font-weight: var(--fw-bold); }
      .creator, .method { color: var(--tohfa-brown); font-weight: var(--fw-semi); }
      .amount { color: var(--tohfa-brown); font-weight: var(--fw-xbold); }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
      <div>
        <h1 class="page-title">{{ S.LIST_TITLE }}</h1>
        <p class="page-subtitle">{{ S.LIST_SUBTITLE }}</p>
      </div>
      <a class="tohfa-btn tohfa-btn-secondary" style="margin-left: auto; text-decoration: none;" routerLink="/payouts">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
      </a>
    </header>

    <ul class="kpis" [attr.aria-label]="S.BATCHES">
      <li class="kpi" *ngFor="let k of kpis()">
        <span class="kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true"><span class="material-symbols-outlined icon">{{ k.icon }}</span></span>
        <span><span class="kpi-value">{{ k.value }}</span><span class="kpi-label">{{ k.label }}</span></span>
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
        {{ S.count(S.BATCH_TAB[t], counts()[t]) }}
      </button>
    </div>

    <div class="toolbar">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="pb-list-search">{{ S.LIST_SEARCH_LABEL }}</label>
        <input id="pb-list-search" type="search" class="tohfa-input" [placeholder]="S.LIST_SEARCH" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event ?? '' })" />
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
        <span class="material-symbols-outlined icon" aria-hidden="true">table_view</span>
      </button>
    </div>

    <div class="section-head">
      <h2>{{ S.BATCHES }}</h2>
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
      [emptyMessage]="S.BATCHES_EMPTY"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="no" let-row><span class="no">{{ row.no }}</span></ng-template>
      <ng-template tohfaCell="batchNumber" let-row>
        <span class="batch-id" *ngIf="row.kind === 'BATCH'; else singleCell">
          <span class="material-symbols-outlined icon" aria-hidden="true">payments</span>{{ row.batchNumber }}
        </span>
        <ng-template #singleCell>
          <span class="batch-id"><span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ row.farmerName }} <small>{{ row.farmerCode }}</small></span>
        </ng-template>
      </ng-template>
      <ng-template tohfaCell="totalFarmers" let-row>{{ row.totalFarmers ?? S.NONE }}</ng-template>
      <ng-template tohfaCell="amount" let-row><span class="amount">{{ money(row) }}</span></ng-template>
      <ng-template tohfaCell="settlementAt" let-row><span class="muted">{{ date(row) }}</span></ng-template>
      <ng-template tohfaCell="createdBy" let-row><span class="creator">{{ row.createdBy ?? S.NONE }}</span></ng-template>
      <ng-template tohfaCell="method" let-row><span class="method">{{ methodLabel(row) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row).cls">
          <span *ngIf="badge(row).icon as i" class="material-symbols-outlined icon" aria-hidden="true">{{ i }}</span>{{ statusLabel(row) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions">
          <a class="row-btn" [routerLink]="link(row)" [attr.aria-label]="S.viewBatch(label(row))">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </a>
          <button type="button" class="row-btn" [attr.aria-label]="S.downloadBatch(label(row))" (click)="download(row)">
            <span class="material-symbols-outlined icon" aria-hidden="true">download</span>
          </button>
        </span>
      </ng-template>
    </tohfa-data-table>
  `,
})
export class PayoutListComponent implements OnInit {
  private readonly store = inject(PayoutBatchesService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly tabs = TABS;
  readonly methods = METHODS;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;

  readonly all = signal<readonly BatchRow[]>([]);
  readonly filter = signal<BatchFilter>(EMPTY_BATCH_FILTER);
  readonly page = signal(1);
  readonly open = signal<'date' | 'filters' | null>(null);

  readonly counts = computed(() => batchCounts(this.all()));
  readonly filtered = computed(() => filterBatches(this.all(), this.filter()));
  readonly rows = computed<Row[]>(() => {
    const start = (this.page() - 1) * PAGE_SIZE;
    return pageRows(this.filtered(), this.page(), PAGE_SIZE).map<ListRow>((r, i) => ({ ...r, no: start + i + 1 }));
  });
  readonly footer = computed(() => {
    const r = pageRange(this.page(), PAGE_SIZE, this.filtered().length);
    return S.showingBatches(r.first, r.last, this.filtered().length);
  });
  readonly rangeLabel = computed(() => formatDateRange(this.filter().dateFrom, this.filter().dateTo) || S.DATE_RANGE);

  readonly kpis = computed(() => {
    const c = this.counts();
    return [
      { icon: 'payments', label: S.KPI_TOTAL_BATCHES, value: c.ALL, tone: 'amber' },
      { icon: 'check_circle', label: S.KPI_COMPLETED, value: c.COMPLETED, tone: 'ok' },
      { icon: 'sync', label: S.KPI_PROCESSING_CAP, value: c.PROCESSING, tone: 'err' },
      { icon: 'hourglass_top', label: S.KPI_AWAITING, value: c.AWAITING_APPROVAL, tone: 'warn' },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'no', header: S.COL_NO },
    { key: 'batchNumber', header: S.COL_BATCH_FARMER },
    { key: 'totalFarmers', header: S.COL_TOTAL_FARMERS },
    { key: 'amount', header: S.COL_TOTAL_AMOUNT },
    { key: 'settlementAt', header: S.COL_SETTLEMENT_DATE },
    { key: 'createdBy', header: S.COL_CREATED_BY },
    { key: 'method', header: S.COL_PAYMENT_METHOD },
    { key: 'status', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.store.batches().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((rows) => this.all.set(rows));
  }

  @HostListener('document:click')
  closePopovers(): void {
    this.open.set(null);
  }

  toggle(which: 'date' | 'filters', event: Event): void {
    event.stopPropagation();
    this.open.update((o) => (o === which ? null : which));
  }

  patch(p: Partial<BatchFilter>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.page.set(1);
  }

  reset(): void {
    this.filter.update((f) => ({ ...EMPTY_BATCH_FILTER, tab: f.tab }));
    this.page.set(1);
  }

  private row(r: Row): BatchRow {
    return r as BatchRow;
  }

  label(r: Row): string {
    const b = this.row(r);
    return b.batchNumber ?? b.farmerName ?? b.id;
  }

  money(r: Row): string {
    return formatRupees(this.row(r).amount);
  }

  date(r: Row): string {
    return formatDateTime(this.row(r).settlementAt);
  }

  methodLabel(r: Row): string {
    return S.METHOD[this.row(r).method];
  }

  badge(r: Row): { cls: string; icon: string | null } {
    return BATCH_BADGE[this.row(r).status];
  }

  statusLabel(r: Row): string {
    return S.BATCH_STATUS[this.row(r).status];
  }

  /** A batch opens its details; a single-farmer payout opens its settled payout (route contract). */
  link(r: Row): string[] {
    const b = this.row(r);
    return b.kind === 'BATCH' ? ['/payouts/batches', b.id] : ['/payouts/request', b.payoutId ?? b.id, 'settled'];
  }

  download(r: Row): void {
    const b = this.row(r);
    if (b.kind === 'BATCH') {
      this.store
        .batch(b.id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((d) => {
          if (d !== null) downloadCsv(S.batchReportFile(d.batchNumber), batchReportCsv(d.farmers));
        });
      return;
    }
    downloadCsv(S.receiptFile(b.payoutId ?? b.id), toCsv([[...S.CSV_LIST_HEADER], this.csvRow(b)]));
  }

  exportCsv(): void {
    downloadCsv(S.LIST_FILE, toCsv([[...S.CSV_LIST_HEADER], ...this.filtered().map((b) => this.csvRow(b))]));
  }

  private csvRow(b: BatchRow): string[] {
    return [
      b.batchNumber ?? `${b.farmerName ?? ''} ${b.farmerCode ?? ''}`.trim(),
      b.totalFarmers === null ? S.NONE : String(b.totalFarmers),
      formatRupees(b.amount, true),
      formatDateTime(b.settlementAt),
      b.createdBy ?? S.NONE,
      S.METHOD[b.method],
      S.BATCH_STATUS[b.status],
    ];
  }
}
