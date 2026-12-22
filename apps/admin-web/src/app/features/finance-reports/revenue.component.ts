/**
 * Accounts & Finance → Revenue (design 68, SA-M11-S26): completed revenue of one warehouse.
 *
 * Data comes from FinanceReportsService (MOCK DATA; header lists `GET /admin/finance/revenue` and
 * the spec gaps). The warehouse · period chip, the channel pills, search and the filter panel all
 * apply at once; Export CSV downloads every filtered row (not just the page) with BR-76's cell rules.
 * Filtering here is convenience only: the API scopes rows to the caller's warehouse (BR-63).
 */
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  buildCsv,
  csvMoney,
  formatDayTime,
  formatInr,
  pageBounds,
  type RevenueChannel,
  type RevenueFilter,
  type RevenueKpis,
  type RevenueMethod,
  type RevenuePeriod,
  type RevenueRow,
  type RevenueTab,
} from './finance-reports.logic';
import { FinanceReportsService } from './finance-reports.service';
import { FINANCE_REPORTS_STRINGS as S } from './finance-reports.strings';
import { FINANCE_STYLES, downloadText } from './finance.styles';

const PAGE_SIZE = 10;
const TABS: readonly RevenueTab[] = ['all', 'orders', 'direct', 'other'];
const METHODS: readonly RevenueMethod[] = ['UPI', 'CASH'];
const PERIODS: readonly RevenuePeriod[] = ['today', 'month'];

@Component({
  selector: 'tohfa-revenue',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_STYLES,
    `
      .scope { position: relative; display: inline-block; margin-top: var(--space-4); }
      .scope-btn {
        display: inline-flex; align-items: center; gap: var(--space-4);
        padding: 0; border: none; background: transparent;
        color: var(--tohfa-brown-deep); font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-bold); cursor: pointer;
      }
      .scope-btn .icon { font-size: var(--icon-chevron); }
      .scope-btn:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
      .menu { left: 0; right: auto; }
      .menu-group { padding: var(--space-6) var(--space-12) var(--space-4); font-size: var(--fs-badge-s); font-weight: var(--fw-xbold); text-transform: uppercase; color: var(--tohfa-muted); }
      .menu button.on { color: var(--tohfa-brown); font-weight: var(--fw-bold); }
      .kpi { flex-direction: row; align-items: center; justify-content: space-between; gap: var(--space-12); }
      .kpi .kpi-value { margin-top: var(--space-6); }
      .toolbar { display: flex; align-items: center; gap: var(--space-10); }
      .filter-wrap { position: relative; }
      .panel {
        position: absolute; top: calc(100% + var(--space-6)); right: 0; z-index: 5;
        display: flex; flex-direction: column; gap: var(--space-8);
        min-width: calc(var(--space-32) * 6); padding: var(--space-12);
        background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card); box-shadow: var(--shadow-dialog);
      }
      .panel label { display: flex; flex-direction: column; gap: var(--space-4); font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-slate); }
      .rid { font-weight: var(--fw-xbold); color: var(--tohfa-brown-deep); }
    `,
  ],
  template: `
    <header class="page-head">
      <div>
        <h1 class="page-title">{{ S.REVENUE_TITLE }}</h1>
        <div class="scope">
          <button type="button" class="scope-btn" [attr.aria-label]="S.SCOPE_MENU" [attr.aria-expanded]="scopeOpen()" (click)="toggleScope($event)">
            {{ scopeLabel() }}<span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
          </button>
          <span class="menu" role="menu" *ngIf="scopeOpen()" (click)="$event.stopPropagation()">
            <span class="menu-group">{{ S.WAREHOUSE_LABEL }}</span>
            <button *ngFor="let w of warehouses" type="button" role="menuitemradio" [attr.aria-checked]="filter().warehouseId === w.id" [class.on]="filter().warehouseId === w.id" (click)="patch({ warehouseId: w.id })">{{ w.name }}</button>
            <span class="menu-group">{{ S.PERIOD_LABEL }}</span>
            <button *ngFor="let p of periods" type="button" role="menuitemradio" [attr.aria-checked]="filter().period === p" [class.on]="filter().period === p" (click)="patch({ period: p })">{{ periodLabel(p) }}</button>
          </span>
        </div>
      </div>
      <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
        <a class="tohfa-btn tohfa-btn-secondary" style="text-decoration: none;" [routerLink]="fromDashboard ? '/dashboard' : '/payouts'">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ fromDashboard ? 'Back to Dashboard' : 'Back to Accounts & Finance' }}
        </a>
        <a class="tohfa-btn tohfa-btn-outline-amber" style="text-decoration: none;" routerLink="/finance/expenses">
          <span class="material-symbols-outlined icon" aria-hidden="true">receipt_long</span>{{ S.VIEW_EXPENSES }}
        </a>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="banner-close" [attr.aria-label]="S.CLOSE" (click)="notice.set(null)"><span class="material-symbols-outlined icon" aria-hidden="true">close</span></button>
    </p>

    <ul class="kpis kpis-4" [attr.aria-label]="S.REV_KPI_REGION">
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_REV_TOTAL }}</span><span class="kpi-value big">{{ money(kpis()?.total) }}</span></span>
        <span class="round-chip tone-ok" aria-hidden="true"><span class="material-symbols-outlined icon">trending_up</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_REV_TODAY }}</span><span class="kpi-value big">{{ money(kpis()?.today) }}</span></span>
        <span class="round-chip tone-amber" aria-hidden="true"><span class="material-symbols-outlined icon">calendar_today</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_REV_ONLINE }}</span><span class="kpi-value big">{{ money(kpis()?.online) }}</span></span>
        <span class="round-chip tone-ok" aria-hidden="true"><span class="material-symbols-outlined icon">shopping_cart</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span><span class="kpi-label">{{ S.KPI_REV_MARKET }}</span><span class="kpi-value big">{{ money(kpis()?.market) }}</span></span>
        <span class="round-chip tone-purple" aria-hidden="true"><span class="material-symbols-outlined icon">storefront</span></span>
      </li>
    </ul>

    <div class="pills" role="group" [attr.aria-label]="S.REV_TABS">
      <button *ngFor="let t of tabs" type="button" class="pill" [class.active]="filter().tab === t" [attr.aria-pressed]="filter().tab === t" (click)="patch({ tab: t })">{{ S.REVENUE_TAB[t] }}</button>
    </div>

    <div class="toolbar">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="rev-search">{{ S.SEARCH }}</label>
        <input id="rev-search" type="search" class="tohfa-input ctl" [placeholder]="S.REV_SEARCH_PLACEHOLDER" [ngModel]="filter().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <div class="filter-wrap">
        <button type="button" class="btn-icon" [class.active]="filter().method !== ''" [attr.aria-label]="S.FILTERS" [attr.aria-expanded]="panelOpen()" (click)="togglePanel($event)">
          <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
        </button>
        <div class="panel" *ngIf="panelOpen()" (click)="$event.stopPropagation()">
          <label>
            {{ S.PAYMENT_METHOD }}
            <select class="tohfa-input" [ngModel]="filter().method" (ngModelChange)="patch({ method: $event })">
              <option value="">{{ S.ALL_METHODS }}</option>
              <option *ngFor="let m of methods" [value]="m">{{ S.REVENUE_METHOD[m] }}</option>
            </select>
          </label>
          <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="patch({ method: '' })">{{ S.CLEAR }}</button>
        </div>
      </div>
      <button *ngIf="canExport" type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="exportCsv()">
        <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.EXPORT_CSV }}
      </button>
    </div>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [alwaysShowPager]="true"
      [pageWindowSize]="5"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREVIOUS"
      [nextLabel]="S.NEXT"
      [emptyMessage]="S.REV_EMPTY"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="id" let-row><span class="rid">{{ row.id }}</span></ng-template>
      <ng-template tohfaCell="orderId" let-row><span class="muted">{{ row.orderId }}</span></ng-template>
      <ng-template tohfaCell="customer" let-row><span class="strong">{{ row.customer }}</span></ng-template>
      <ng-template tohfaCell="amount" let-row><span class="strong">{{ money(row.amount) }}</span></ng-template>
      <ng-template tohfaCell="at" let-row><span class="muted">{{ dateTime(row.at) }}</span></ng-template>
      <ng-template tohfaCell="status"><span class="tohfa-badge tohfa-badge-sm tohfa-badge-success">{{ S.COMPLETED }}</span></ng-template>
      <ng-template tohfaCell="action" let-row>
        <span class="actions">
          <button type="button" class="kebab" [attr.aria-label]="S.moreActions(text(row.id))" [attr.aria-expanded]="menuFor() === row.id" (click)="toggleMenu(text(row.id), $event)">
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <span class="menu" role="menu" *ngIf="menuFor() === row.id" (click)="$event.stopPropagation()">
            <button type="button" role="menuitem" (click)="copy(text(row.id))">{{ S.MENU_COPY_REV_ID }}</button>
          </span>
        </span>
      </ng-template>
    </tohfa-data-table>
  `,
})
export class RevenueComponent implements OnInit {
  private readonly service = inject(FinanceReportsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly fromDashboard = this.route.snapshot.queryParamMap.get('from') === 'dashboard';

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly tabs = TABS;
  readonly methods = METHODS;
  readonly periods = PERIODS;
  readonly warehouses = this.service.revenueWarehouses();

  // UI gating only; GET /admin/exports/finance-revenue re-checks `report.export.file` (BR-76).
  readonly canExport = this.rbac.can('report.export.file');

  readonly filter = signal<RevenueFilter>({ tab: 'all', query: '', method: '', warehouseId: this.service.revenueDefaultWarehouse(), period: 'today' });
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly kpis = signal<RevenueKpis | null>(null);
  readonly scopeOpen = signal(false);
  readonly panelOpen = signal(false);
  readonly menuFor = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly columns: readonly Column[] = [
    { key: 'no', header: S.COL_NO },
    { key: 'id', header: S.COL_REVENUE_ID },
    { key: 'orderId', header: S.COL_ORDER_ID },
    { key: 'customer', header: S.COL_CUSTOMER },
    { key: 'channel', header: S.COL_CHANNEL, format: (v) => S.REVENUE_CHANNEL[v as RevenueChannel] ?? String(v) },
    { key: 'amount', header: S.COL_AMOUNT_REV },
    { key: 'method', header: S.COL_METHOD, format: (v) => S.REVENUE_METHOD[v as RevenueMethod] ?? String(v) },
    { key: 'at', header: S.COL_DATE },
    { key: 'status', header: S.COL_STATUS },
    { key: 'action', header: S.COL_ACTION },
  ];

  readonly scopeLabel = computed(() => {
    const f = this.filter();
    const name = this.warehouses.find((w) => w.id === f.warehouseId)?.name ?? f.warehouseId;
    return S.scopeChip(name, this.periodLabel(f.period));
  });

  readonly footer = computed(() => {
    const b = pageBounds(this.page(), PAGE_SIZE, this.total());
    return S.showingRecords(b.first, b.last, this.total());
  });

  ngOnInit(): void {
    this.load();
  }

  @HostListener('document:click')
  closePopovers(): void {
    this.scopeOpen.set(false);
    this.panelOpen.set(false);
    this.menuFor.set(null);
  }

  patch(p: Partial<RevenueFilter>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.scopeOpen.set(false);
    this.page.set(1);
    this.load();
  }

  goToPage(p: number): void {
    this.page.set(p);
    this.load();
  }

  toggleScope(e: Event): void {
    e.stopPropagation();
    this.panelOpen.set(false);
    this.menuFor.set(null);
    this.scopeOpen.update((o) => !o);
  }

  togglePanel(e: Event): void {
    e.stopPropagation();
    this.scopeOpen.set(false);
    this.menuFor.set(null);
    this.panelOpen.update((o) => !o);
  }

  toggleMenu(id: string, e: Event): void {
    e.stopPropagation();
    this.scopeOpen.set(false);
    this.panelOpen.set(false);
    this.menuFor.update((c) => (c === id ? null : id));
  }

  copy(id: string): void {
    this.menuFor.set(null);
    void navigator.clipboard?.writeText(id).then(() => this.notice.set(S.copied(id)));
  }

  exportCsv(): void {
    this.service
      .revenueExport(this.filter())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        const csv = buildCsv(
          [S.COL_NO, S.COL_REVENUE_ID, S.COL_ORDER_ID, S.COL_CUSTOMER, S.COL_CHANNEL, S.COL_AMOUNT_REV, S.COL_METHOD, S.COL_DATE, S.COL_STATUS],
          rows.map((r, i) => [i + 1, r.id, r.orderId, r.customer, S.REVENUE_CHANNEL[r.channel], csvMoney(r.amount), S.REVENUE_METHOD[r.method], r.at.replace('T', ' '), S.COMPLETED]),
        );
        downloadText(S.REV_CSV_FILE, csv);
        this.notice.set(S.revenueExported(rows.length));
      });
  }

  periodLabel(p: RevenuePeriod): string {
    return p === 'today' ? S.TODAY : S.THIS_MONTH;
  }

  text(v: unknown): string {
    return typeof v === 'string' ? v : '';
  }

  money(v: unknown): string {
    return typeof v === 'number' ? formatInr(v) : S.NOT_AVAILABLE;
  }

  dateTime(v: unknown): string {
    return formatDayTime(this.text(v));
  }

  private load(): void {
    this.service
      .revenue({ ...this.filter(), page: this.page(), pageSize: PAGE_SIZE })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        const offset = (res.page - 1) * PAGE_SIZE;
        this.rows.set(res.items.map((r: RevenueRow, i) => ({ ...r, no: offset + i + 1 })));
        this.total.set(res.total);
        this.page.set(res.page);
        this.kpis.set(res.kpis);
      });
  }
}
