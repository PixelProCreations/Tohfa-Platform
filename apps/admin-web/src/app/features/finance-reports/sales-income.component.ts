/**
 * Accounts & Finance → Sales Income & Revenue (design 36, SA-M11-S25).
 *
 * Data comes from FinanceReportsService (MOCK DATA; its header lists the endpoints and spec gaps).
 * Search and the four selects apply at once; the KPI tiles cover the whole filtered set (the drawn
 * tiles while nothing is filtered). Invoice numbers open the Invoices screen (/finance/invoices).
 * Filtering here is convenience only: what a role may see is decided server-side (BR-63).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  EMPTY_SALE_FILTER,
  formatDay,
  formatInrExact,
  formatMonth,
  pageBounds,
  type SaleFilter,
  type SaleRow,
  type SaleStatus,
  type SalesChannel,
  type SalesKpis,
} from './finance-reports.logic';
import { FinanceReportsService } from './finance-reports.service';
import { FINANCE_REPORTS_STRINGS as S } from './finance-reports.strings';
import { FINANCE_STYLES } from './finance.styles';

const PAGE_SIZE = 10;
const CHANNELS: readonly SalesChannel[] = ['B2B', 'ONLINE', 'HORECA', 'MARKET', 'DIRECT'];
const STATUSES: readonly SaleStatus[] = ['COLLECTED', 'PENDING', 'FAILED', 'REFUND_FAILED'];

const CHANNEL_BADGE: Readonly<Record<SalesChannel, string>> = {
  B2B: 'tohfa-badge-info',
  ONLINE: 'tohfa-badge-purple',
  HORECA: 'tohfa-badge-warning',
  MARKET: 'tohfa-badge-success',
  DIRECT: 'tohfa-badge-neutral',
};

const STATUS_BADGE: Readonly<Record<SaleStatus, { cls: string; icon: string }>> = {
  COLLECTED: { cls: 'tohfa-badge-success', icon: 'check_circle' },
  PENDING: { cls: 'tohfa-badge-warning', icon: 'schedule' },
  FAILED: { cls: 'tohfa-badge-danger', icon: 'cancel' },
  REFUND_FAILED: { cls: 'tohfa-badge-danger', icon: 'cancel' },
};

interface Tile {
  icon: string;
  label: string;
  value: string;
  tone: string;
  muted?: boolean;
}

@Component({
  selector: 'tohfa-sales-income',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_STYLES,
    `
      .kpi { gap: var(--space-8); }
      .kpi-head { display: flex; align-items: center; gap: var(--space-6); }
      .kpi-head .icon { font-size: var(--icon-row-action); background: transparent; }
      .kpi-head .kpi-label { color: var(--tohfa-brown); }
      .filters { display: grid; grid-template-columns: 1.6fr repeat(4, 1fr); gap: var(--space-10); }
      .filters .select-wrap, .filters select { width: 100%; }
      .count { margin: 0; font-size: var(--fs-dense); color: var(--tohfa-slate); }
      .footer-note { display: inline-flex; align-items: center; gap: var(--space-6); }
      .inv { color: var(--tohfa-ink); font-weight: var(--fw-xbold); text-decoration: none; }
      .inv:hover { color: var(--tohfa-brown); text-decoration: underline; }
      @media (max-width: 1100px) { .filters { grid-template-columns: 1fr 1fr; } }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="head-left">
        <span class="tohfa-kpi-chip head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">payments</span></span>
        <div>
          <h1 class="page-title">{{ S.SALES_TITLE }}</h1>
          <p class="page-subtitle">{{ S.SALES_SUBTITLE }}</p>
        </div>
      </div>
      <div class="head-actions">
        <a class="tohfa-btn tohfa-btn-secondary" style="text-decoration: none;" routerLink="/payouts">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
        </a>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="banner-close" [attr.aria-label]="S.CLOSE" (click)="notice.set(null)"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
    </p>

    <ul class="kpis kpis-7" [attr.aria-label]="S.SALES_KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let t of tiles()" [attr.title]="t.muted ? S.NET_SALES_HINT : null">
        <span class="kpi-head"><span class="material-symbols-outlined icon" [ngClass]="t.tone" aria-hidden="true">{{ t.icon }}</span><span class="kpi-label">{{ t.label }}</span></span>
        <span class="kpi-value" [class.kpi-muted]="t.muted">{{ t.value }}</span>
      </li>
    </ul>

    <section class="filters" [attr.aria-label]="S.SEARCH">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="sales-search">{{ S.SEARCH }}</label>
        <input id="sales-search" type="search" class="tohfa-input ctl" [placeholder]="S.SALES_SEARCH_PLACEHOLDER" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <label class="select-wrap">
        <span class="visually-hidden">{{ S.DATE_RANGE }}</span>
        <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
        <select class="tohfa-input ctl" [ngModel]="filter().month" (ngModelChange)="patch({ month: $event })">
          <option value="">{{ S.DATE_RANGE }}</option>
          <option *ngFor="let m of months" [value]="m">{{ monthLabel(m) }}</option>
        </select>
      </label>
      <label class="select-wrap">
        <span class="visually-hidden">{{ S.SALES_CHANNEL_LABEL }}</span>
        <span class="material-symbols-outlined icon" aria-hidden="true">hub</span>
        <select class="tohfa-input ctl" [ngModel]="filter().channel" (ngModelChange)="patch({ channel: $event })">
          <option value="">{{ S.SALES_CHANNEL_LABEL }}</option>
          <option *ngFor="let c of channels" [value]="c">{{ S.SALES_CHANNEL[c] }}</option>
        </select>
      </label>
      <label class="select-wrap">
        <span class="visually-hidden">{{ S.PAYMENT_STATUS }}</span>
        <span class="material-symbols-outlined icon" aria-hidden="true">credit_card</span>
        <select class="tohfa-input ctl" [ngModel]="filter().status" (ngModelChange)="patch({ status: $event })">
          <option value="">{{ S.PAYMENT_STATUS }}</option>
          <option *ngFor="let s of statuses" [value]="s">{{ S.SALE_STATUS[s] }}</option>
        </select>
      </label>
      <label class="select-wrap">
        <span class="visually-hidden">{{ S.WAREHOUSE_LABEL }}</span>
        <span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span>
        <select class="tohfa-input ctl" [ngModel]="filter().warehouseId" (ngModelChange)="patch({ warehouseId: $event })">
          <option value="">{{ S.WAREHOUSE_LABEL }}</option>
          <option *ngFor="let w of warehouses" [value]="w.id">{{ w.name }}</option>
        </select>
      </label>
    </section>

    <p class="count">{{ countLine() }}</p>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [pageWindowSize]="3"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="S.SALES_EMPTY"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="id" let-row><span class="strong">{{ row.id }}</span></ng-template>
      <ng-template tohfaCell="customer" let-row><span class="strong">{{ row.customer }}</span><span class="sub">{{ row.customerType }}</span></ng-template>
      <ng-template tohfaCell="channel" let-row><span class="tohfa-badge tohfa-badge-sm" [ngClass]="channelBadge(row.channel)">{{ channelLabel(row.channel) }}</span></ng-template>
      <ng-template tohfaCell="gross" let-row><span class="strong">{{ money(row.gross) }}</span></ng-template>
      <ng-template tohfaCell="collected" let-row><span class="strong">{{ money(row.collected) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm status-badge" [ngClass]="statusBadge(row.status).cls">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ statusBadge(row.status).icon }}</span>{{ statusLabel(row.status) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="invoiceNo" let-row>
        <ng-container *ngIf="row.invoiceNo; else noInvoice">
          <a class="inv" routerLink="/finance/invoices" [attr.aria-label]="S.viewInvoice(text(row.invoiceNo))">{{ row.invoiceNo }}</a>
          <span class="sub">{{ S.tax(money(row.tax)) }}</span>
        </ng-container>
        <ng-template #noInvoice><span class="muted">{{ S.NOT_AVAILABLE }}</span></ng-template>
      </ng-template>
      <ng-template tohfaCell="action" let-row>
        <span class="actions">
          <button type="button" class="eye" [attr.aria-label]="S.viewSale(text(row.id))" (click)="open(row)">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </button>
          <button type="button" class="kebab" [attr.aria-label]="S.moreActions(text(row.id))" [attr.aria-expanded]="menuFor() === row.id" (click)="toggleMenu(text(row.id), $event)">
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <span class="menu" role="menu" *ngIf="menuFor() === row.id" (click)="$event.stopPropagation()">
            <button type="button" role="menuitem" (click)="open(row)">{{ S.MENU_VIEW_DETAILS }}</button>
            <a *ngIf="row.invoiceNo" role="menuitem" routerLink="/finance/invoices">{{ S.MENU_VIEW_INVOICE }}</a>
            <button type="button" role="menuitem" (click)="copyId(text(row.id))">{{ S.MENU_COPY_ID }}</button>
          </span>
        </span>
      </ng-template>
    </tohfa-data-table>

    <div class="tohfa-dialog-scrim scrim" *ngIf="selected() as s" (click)="selected.set(null)">
      <div class="tohfa-dialog dialog" role="dialog" aria-modal="true" [attr.aria-label]="S.SALE_DETAIL_TITLE" (click)="$event.stopPropagation()">
        <div class="dialog-head">
          <h2><span class="material-symbols-outlined icon" aria-hidden="true">receipt</span>{{ S.SALE_DETAIL_TITLE }} · {{ s.id }}</h2>
          <button type="button" class="dialog-close" [attr.aria-label]="S.CLOSE" (click)="selected.set(null)"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
        </div>
        <div class="dialog-body">
          <dl class="dl">
            <div><dt>{{ S.COL_CUSTOMER }}</dt><dd>{{ s.customer }}</dd></div>
            <div><dt>{{ S.DETAIL_CUSTOMER_TYPE }}</dt><dd>{{ s.customerType }}</dd></div>
            <div><dt>{{ S.COL_CHANNEL }}</dt><dd>{{ channelLabel(s.channel) }}</dd></div>
            <div><dt>{{ S.WAREHOUSE_LABEL }}</dt><dd>{{ s.warehouse }}</dd></div>
            <div><dt>{{ S.DETAIL_DATE }}</dt><dd>{{ day(s.date) }}</dd></div>
            <div><dt>{{ S.COL_STATUS }}</dt><dd>{{ statusLabel(s.status) }}</dd></div>
            <div><dt>{{ S.COL_GROSS_AMOUNT }}</dt><dd>{{ money(s.gross) }}</dd></div>
            <div><dt>{{ S.COL_DISCOUNT }}</dt><dd>{{ money(s.discount) }}</dd></div>
            <div><dt>{{ S.COL_REFUND }}</dt><dd>{{ money(s.refund) }}</dd></div>
            <div><dt>{{ S.COL_COLLECTED }}</dt><dd>{{ money(s.collected) }}</dd></div>
            <div><dt>{{ S.COL_PENDING }}</dt><dd>{{ money(s.pending) }}</dd></div>
            <div><dt>{{ S.COL_INVOICE }}</dt><dd>{{ s.invoiceNo ?? S.NOT_AVAILABLE }} <span class="sub" *ngIf="s.tax !== null">{{ S.tax(money(s.tax)) }}</span></dd></div>
          </dl>
        </div>
        <div class="dialog-foot">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="selected.set(null)">{{ S.CLOSE }}</button>
          <a *ngIf="s.invoiceNo" class="tohfa-btn tohfa-btn-primary" routerLink="/finance/invoices">{{ S.MENU_VIEW_INVOICE }}</a>
        </div>
      </div>
    </div>
  `,
})
export class SalesIncomeComponent implements OnInit {
  private readonly service = inject(FinanceReportsService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly channels = CHANNELS;
  readonly statuses = STATUSES;
  readonly months = this.service.salesMonths();
  readonly warehouses = this.service.salesWarehouses();

  readonly filter = signal<SaleFilter>({ ...EMPTY_SALE_FILTER });
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly kpis = signal<SalesKpis | null>(null);
  readonly menuFor = signal<string | null>(null);
  readonly selected = signal<SaleRow | null>(null);
  readonly notice = signal<string | null>(null);

  readonly columns: readonly Column[] = [
    { key: 'id', header: S.COL_SALE_ID },
    { key: 'customer', header: S.COL_CUSTOMER },
    { key: 'channel', header: S.COL_CHANNEL },
    { key: 'warehouse', header: S.WAREHOUSE_LABEL },
    { key: 'gross', header: S.COL_GROSS_AMOUNT },
    { key: 'discount', header: S.COL_DISCOUNT, format: (v) => this.money(v) },
    { key: 'refund', header: S.COL_REFUND, format: (v) => this.money(v) },
    { key: 'collected', header: S.COL_COLLECTED },
    { key: 'pending', header: S.COL_PENDING, format: (v) => this.money(v) },
    { key: 'status', header: S.COL_STATUS },
    { key: 'invoiceNo', header: S.COL_INVOICE },
    { key: 'action', header: S.COL_ACTION },
  ];

  readonly tiles = computed<Tile[]>(() => {
    const k = this.kpis();
    const m = (p: number | undefined): string => (p === undefined ? S.NOT_AVAILABLE : formatInrExact(p));
    return [
      { icon: 'payments', label: S.KPI_GROSS_SALES, value: m(k?.gross), tone: 'tone-ok' },
      { icon: 'sell', label: S.KPI_DISCOUNTS, value: m(k?.discount), tone: 'tone-amber' },
      { icon: 'sync', label: S.KPI_REFUNDS, value: m(k?.refund), tone: 'tone-err' },
      { icon: 'verified', label: S.KPI_COLLECTED, value: m(k?.collected), tone: 'tone-ok' },
      { icon: 'schedule', label: S.KPI_PENDING, value: m(k?.pending), tone: 'tone-warn' },
      { icon: 'error', label: S.KPI_FAILED, value: m(k?.failed), tone: 'tone-err' },
      { icon: 'bar_chart', label: S.KPI_NET_SALES, value: S.NOT_DEFINED, tone: 'tone-info', muted: true },
    ];
  });

  readonly countLine = computed(() => {
    const k = this.kpis();
    return k ? S.salesCount(k.count, k.channels) : '';
  });

  readonly footer = computed(() => {
    const b = pageBounds(this.page(), PAGE_SIZE, this.total());
    return S.salesShowing(b.first, b.last, this.total());
  });

  ngOnInit(): void {
    this.load();
  }

  @HostListener('document:click')
  closeMenu(): void {
    this.menuFor.set(null);
  }

  @HostListener('document:keydown.escape')
  closeDialog(): void {
    this.selected.set(null);
    this.menuFor.set(null);
  }

  patch(p: Partial<SaleFilter>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.page.set(1);
    this.load();
  }

  goToPage(p: number): void {
    this.page.set(p);
    this.load();
  }

  toggleMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.menuFor.update((c) => (c === id ? null : id));
  }

  open(row: Row): void {
    this.menuFor.set(null);
    this.selected.set(row as SaleRow);
  }

  copyId(id: string): void {
    this.menuFor.set(null);
    void navigator.clipboard?.writeText(id).then(() => this.notice.set(S.copied(id)));
  }

  text(v: unknown): string {
    return typeof v === 'string' ? v : '';
  }

  money(v: unknown): string {
    return typeof v === 'number' ? formatInrExact(v) : S.NOT_AVAILABLE;
  }

  day(iso: string): string {
    return formatDay(iso);
  }

  monthLabel(ym: string): string {
    return formatMonth(ym);
  }

  channelBadge(c: unknown): string {
    return CHANNEL_BADGE[c as SalesChannel] ?? 'tohfa-badge-neutral';
  }

  channelLabel(c: unknown): string {
    return S.SALES_CHANNEL[c as SalesChannel] ?? this.text(c);
  }

  statusBadge(s: unknown): { cls: string; icon: string } {
    return STATUS_BADGE[s as SaleStatus] ?? STATUS_BADGE.PENDING;
  }

  statusLabel(s: unknown): string {
    return S.SALE_STATUS[s as SaleStatus] ?? this.text(s);
  }

  private load(): void {
    this.service
      .sales({ ...this.filter(), page: this.page(), pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.rows.set(res.items satisfies SaleRow[]);
        this.total.set(res.total);
        this.page.set(res.page);
        this.kpis.set(res.kpis);
      });
  }
}
