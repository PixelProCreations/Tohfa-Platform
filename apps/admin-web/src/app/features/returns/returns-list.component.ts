/**
 * Accounts & Finance → Returns, RMA & Refunds (design 35.png).
 *
 * Data comes from ReturnsService, which serves MOCK DATA today (see its header for the real
 * endpoints and spec gaps). Filters apply as soon as they change. Filtering here is convenience
 * only: warehouse scope is enforced server-side (BR-30, BR-154).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { FINANCE_LIST_STYLES } from '../invoices/finance-list.styles';
import { CHANNEL_BADGE, formatDate, formatMonth, formatRupees } from '../invoices/invoices.logic';
import {
  EMPTY_RETURN_FILTER,
  RETURN_CHANNELS,
  RETURN_STATUSES,
  RETURN_STATUS_BADGE,
  RETURN_STATUS_ICON,
  type ReturnFilter,
  type ReturnKpis,
  type ReturnRow,
} from './returns.logic';
import type { MockWarehouse } from './returns.mock';
import { ReturnsService } from './returns.service';
import { RETURNS_STRINGS as S } from './returns.strings';

const PAGE_SIZE = 10;
const PAGE_WINDOW = 3;

interface Kpi {
  icon: string;
  label: string;
  value: string;
  tone: 'ok' | 'amber' | 'err';
}

@Component({
  selector: 'tohfa-returns-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_LIST_STYLES,
    `
      .rma {
        font-weight: var(--fw-xbold);
        color: var(--info);
      }
      .customer {
        font-weight: var(--fw-semi);
        color: var(--tohfa-brown);
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">sync_alt</span>
      </span>
      <div>
        <h1 class="page-title">{{ S.TITLE }}</h1>
        <p class="page-subtitle">{{ S.SUBTITLE }}</p>
      </div>
      <a class="tohfa-btn tohfa-btn-secondary" style="margin-left: auto; text-decoration: none;" routerLink="/payouts">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
      </a>
    </header>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
        <span class="tohfa-kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-value">{{ k.value }}</span>
          <span class="kpi-label">{{ k.label }}</span>
        </span>
      </li>
    </ul>

    <section class="filters" [attr.aria-label]="S.FILTERS_REGION">
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="rma-search">{{ S.SEARCH_LABEL }}</label>
        <input id="rma-search" type="search" class="tohfa-input" [placeholder]="S.SEARCH_PLACEHOLDER" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
        <label class="visually-hidden" for="rma-status">{{ S.FILTER_STATUS }}</label>
        <select id="rma-status" class="tohfa-input" [ngModel]="filter().status" (ngModelChange)="patch({ status: $event })">
          <option value="">{{ S.FILTER_STATUS }}</option>
          <option *ngFor="let s of statuses" [value]="s">{{ S.STATUS[s] }}</option>
        </select>
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
        <label class="visually-hidden" for="rma-date">{{ S.FILTER_DATE }}</label>
        <select id="rma-date" class="tohfa-input" [ngModel]="filter().month" (ngModelChange)="patch({ month: $event })">
          <option value="">{{ S.FILTER_DATE }}</option>
          <option *ngFor="let m of months()" [value]="m">{{ month(m) }}</option>
        </select>
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">sell</span>
        <label class="visually-hidden" for="rma-channel">{{ S.FILTER_CHANNEL }}</label>
        <select id="rma-channel" class="tohfa-input" [ngModel]="filter().channel" (ngModelChange)="patch({ channel: $event })">
          <option value="">{{ S.FILTER_CHANNEL }}</option>
          <option *ngFor="let c of channels" [value]="c">{{ S.CHANNEL[c] }}</option>
        </select>
      </div>
      <div class="field">
        <span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span>
        <label class="visually-hidden" for="rma-wh">{{ S.FILTER_WAREHOUSE }}</label>
        <select id="rma-wh" class="tohfa-input" [ngModel]="filter().warehouseId" (ngModelChange)="patch({ warehouseId: $event })">
          <option value="">{{ S.FILTER_WAREHOUSE }}</option>
          <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
        </select>
      </div>
    </section>

    <p class="summary-line">{{ S.summaryLine(counts()?.total ?? 0, counts()?.pendingReview ?? 0) }}</p>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [pageWindowSize]="pageWindow"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="S.EMPTY"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="id" let-row><span class="rma">{{ ret(row).id }}</span></ng-template>
      <ng-template tohfaCell="customerName" let-row><span class="customer">{{ ret(row).customerName }}</span></ng-template>
      <ng-template tohfaCell="channel" let-row>
        <span class="tohfa-badge tohfa-badge-sm pill" [ngClass]="channelBadge(ret(row))">{{ S.CHANNEL[ret(row).channel] }}</span>
      </ng-template>
      <ng-template tohfaCell="product" let-row><span class="customer">{{ ret(row).product }}</span></ng-template>
      <ng-template tohfaCell="qtyKg" let-row>{{ S.kg(ret(row).qtyKg) }}</ng-template>
      <ng-template tohfaCell="refundPaise" let-row><span class="strong">{{ money(ret(row).refundPaise) }}</span></ng-template>
      <ng-template tohfaCell="requestDate" let-row><span class="muted">{{ date(ret(row).requestDate) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm status-badge" [ngClass]="badge(ret(row))">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ icon(ret(row)) }}</span>{{ S.STATUS[ret(row).status] }}
        </span>
      </ng-template>
      <ng-template tohfaCell="warehouseId" let-row>
        <a class="tohfa-btn tohfa-btn-outline-amber act-btn" [routerLink]="['/finance/returns', ret(row).id]" [attr.aria-label]="S.viewReturn(ret(row).id)">
          <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW_DETAILS }}
        </a>
      </ng-template>
    </tohfa-data-table>
  `,
})
export class ReturnsListComponent implements OnInit {
  private readonly returns = inject(ReturnsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly statuses = RETURN_STATUSES;
  readonly channels = RETURN_CHANNELS;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;

  readonly filter = signal<ReturnFilter>({ ...EMPTY_RETURN_FILTER });
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly counts = signal<ReturnKpis | null>(null);
  readonly months = signal<string[]>([]);
  readonly warehouses = signal<readonly MockWarehouse[]>([]);

  readonly columns: readonly Column[] = [
    { key: 'id', header: S.COL_RMA },
    { key: 'saleId', header: S.COL_SALE },
    { key: 'customerName', header: S.COL_CUSTOMER },
    { key: 'channel', header: S.COL_CHANNEL },
    { key: 'product', header: S.COL_PRODUCT },
    { key: 'qtyKg', header: S.COL_QTY },
    { key: 'refundPaise', header: S.COL_REFUND },
    { key: 'requestDate', header: S.COL_DATE },
    { key: 'status', header: S.COL_STATUS },
    // The action column is keyed on a field no other column uses, so it gets its own template.
    { key: 'warehouseId', header: S.COL_ACTION },
  ];

  readonly kpis = computed<Kpi[]>(() => {
    const c = this.counts();
    return [
      { icon: 'deployed_code', label: S.KPI_TOTAL, value: String(c?.total ?? 0), tone: 'ok' },
      { icon: 'schedule', label: S.KPI_PENDING, value: String(c?.pendingReview ?? 0), tone: 'amber' },
      { icon: 'check_circle', label: S.KPI_APPROVED, value: String(c?.approved ?? 0), tone: 'ok' },
      { icon: 'account_balance_wallet', label: S.KPI_REFUNDED, value: formatRupees(c?.refundedPaise ?? 0, { whole: true }), tone: 'amber' },
      { icon: 'cancel', label: S.KPI_REJECTED, value: String(c?.rejected ?? 0), tone: 'err' },
    ];
  });

  readonly footer = computed(() => {
    const total = this.total();
    const first = total === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showing(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });

  ngOnInit(): void {
    this.returns.months().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((m) => this.months.set(m));
    this.returns.warehouses().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((w) => this.warehouses.set(w));
    this.returns.summary().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((c) => this.counts.set(c));
    this.load();
  }

  patch(change: Partial<ReturnFilter>): void {
    this.filter.update((f) => ({ ...f, ...change }));
    this.page.set(1);
    this.load();
  }

  goToPage(page: number): void {
    this.page.set(page);
    this.load();
  }

  ret(row: Row): ReturnRow {
    return row as ReturnRow;
  }

  money(paise: number): string {
    return formatRupees(paise, { whole: true });
  }

  date(value: string): string {
    return formatDate(value, true);
  }

  month(value: string): string {
    return formatMonth(value);
  }

  badge(row: ReturnRow): string {
    return RETURN_STATUS_BADGE[row.status];
  }

  icon(row: ReturnRow): string {
    return RETURN_STATUS_ICON[row.status];
  }

  channelBadge(row: ReturnRow): string {
    return CHANNEL_BADGE[row.channel];
  }

  private load(): void {
    this.returns
      .list({ ...this.filter(), page: this.page(), pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.rows.set(res.items);
        this.total.set(res.total);
        this.page.set(res.page);
      });
  }
}
