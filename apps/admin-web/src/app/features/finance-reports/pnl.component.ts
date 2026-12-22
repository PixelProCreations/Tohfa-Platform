/**
 * Accounts & Finance → Profit & Loss: one page, two tabs kept in `?tab=` —
 * Summary (design 32, SA-M11-S02) and By Warehouse (design 67, SA-M11-S02a).
 *
 * Data comes from FinanceReportsService (MOCK DATA; its header lists the endpoints and the spec
 * gaps — no API serves a P&L today). The period / zone / warehouse selects really re-scope the
 * figures; while they are at their defaults the drawn figures are shown, including the design's
 * own arithmetic slips (finance-reports.mock.ts lists them).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  buildCsv,
  csvMoney,
  formatInr,
  formatInrDeduction,
  formatTenths,
  pageBounds,
  profitMarginTenths,
  type PnlStatement,
  type PnlWarehouseRow,
} from './finance-reports.logic';
import { FinanceReportsService, type PnlOverview, type PnlPeriodId, type PnlScope, type WarehouseOption } from './finance-reports.service';
import { FINANCE_REPORTS_STRINGS as S } from './finance-reports.strings';
import { PnlTrendChartComponent } from './pnl-trend-chart.component';
import { FINANCE_STYLES, downloadText } from './finance.styles';

type Tab = 'summary' | 'warehouse';
const PAGE_SIZES = [10, 25, 50] as const;

interface StatementLine {
  label: string;
  key: keyof PnlStatement;
  kind: 'plain' | 'total' | 'deduction';
}

const LINES: readonly StatementLine[] = [
  { label: S.LINE_SALES, key: 'salesRevenue', kind: 'plain' },
  { label: S.LINE_OTHER_INCOME, key: 'otherIncome', kind: 'plain' },
  { label: S.LINE_TOTAL_REVENUE, key: 'totalRevenue', kind: 'total' },
  { label: S.LINE_COGS, key: 'cogs', kind: 'deduction' },
  { label: S.LINE_GROSS_PROFIT, key: 'grossProfit', kind: 'total' },
  { label: S.LINE_OPEX, key: 'operatingExpenses', kind: 'deduction' },
  { label: S.LINE_OTHER_EXPENSES, key: 'otherExpenses', kind: 'deduction' },
  { label: S.LINE_NET_PROFIT, key: 'netProfit', kind: 'total' },
];

@Component({
  selector: 'tohfa-pnl',
  standalone: true,
  imports: [CommonModule, FormsModule, DataTableComponent, DataTableCellDirective, PnlTrendChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    FINANCE_STYLES,
    `
      .kpi { align-items: center; gap: var(--space-6); text-align: center; }
      .kpi .icon { color: var(--tohfa-amber); font-size: var(--icon-input); }
      .tabs { display: grid; grid-template-columns: repeat(2, minmax(0, calc(var(--space-32) * 6))); gap: var(--space-8); }
      .tab {
        min-height: var(--tohfa-min-touch-target);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .tab.active { background: var(--tohfa-amber); border-color: var(--tohfa-amber); color: var(--tohfa-neutral-white); }
      .tab:focus-visible { outline: none; box-shadow: var(--tohfa-focus-ring); }
      .summary-grid { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1fr); gap: var(--space-14); align-items: start; }
      .right-col { display: flex; flex-direction: column; gap: var(--space-14); }
      .statement-card { padding: 0; overflow: hidden; }
      .statement-card .card-head { padding: var(--space-16) var(--space-18) var(--space-8); }
      .statement { width: 100%; border-collapse: collapse; font-size: var(--fs-cell); }
      .statement th {
        padding: var(--space-12) var(--space-18);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-table-header);
        font-weight: var(--fw-xbold);
        text-transform: uppercase;
        text-align: left;
      }
      .statement td { padding: var(--space-14) var(--space-18); border-bottom: var(--border-divider); font-weight: var(--fw-bold); }
      .statement .amt { text-align: right; }
      .statement tr.total td { background: var(--ok-bg); color: var(--ok); font-weight: var(--fw-xbold); }
      .statement tr.deduction .amt { color: var(--err); }
      .compare { display: grid; grid-template-columns: 1fr auto 1fr auto; align-items: center; gap: var(--space-12); }
      .cmp-box { padding: var(--space-12) var(--space-14); border-radius: var(--r-md); }
      .cmp-box .lbl { display: block; font-size: var(--fs-badge); font-weight: var(--fw-semi); }
      .cmp-box .val { display: block; margin-top: var(--space-4); font-size: var(--fs-page); font-weight: var(--fw-xbold); }
      .cmp-now { background: var(--ok-bg); }
      .cmp-now .lbl { color: var(--ok); }
      .cmp-prev { background: var(--tohfa-page); }
      .cmp-prev .lbl { color: var(--tohfa-brown); }
      .vs {
        display: inline-flex; align-items: center; justify-content: center;
        padding: var(--space-6); border-radius: var(--r-circle);
        background: var(--tohfa-page); color: var(--tohfa-muted); font-size: var(--fs-badge); font-weight: var(--fw-bold);
      }
      .change { padding: var(--space-10) var(--space-12); border-radius: var(--r-md); background: var(--ok-bg); text-align: center; }
      .change.down { background: var(--err-bg); }
      .change .val { display: flex; align-items: center; gap: var(--space-4); color: var(--ok); font-size: var(--fs-card); font-weight: var(--fw-xbold); }
      .change.down .val { color: var(--err); }
      .change .lbl { display: block; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .legend { display: flex; gap: var(--space-12); font-size: var(--fs-badge); font-weight: var(--fw-semi); color: var(--tohfa-slate); }
      .legend span { display: inline-flex; align-items: center; gap: var(--space-6); }
      .dot { width: var(--space-8); height: var(--space-8); border-radius: var(--r-circle); }
      .dot-rev { background: var(--ok); }
      .dot-exp { background: var(--tohfa-amber); }
      .table-card { padding: 0; gap: 0; overflow: hidden; }
      .table-card .card-head { padding: var(--space-16) var(--space-18); }
      .table-card .search { flex: 0 1 calc(var(--space-32) * 9); }
      .zone { color: var(--tohfa-brown); font-weight: var(--fw-bold); }
      .gp { font-weight: var(--fw-bold); }
      .rows-per-page { display: inline-flex; align-items: center; gap: var(--space-6); font-size: var(--fs-dense); font-weight: var(--fw-semi); }
      .rows-per-page select { width: auto; padding: var(--space-4) var(--space-8); }
      .with-total ::ng-deep tbody tr:last-child td { background: var(--tohfa-amber-tint); font-weight: var(--fw-xbold); }
      @media (max-width: 1100px) {
        .summary-grid { grid-template-columns: 1fr; }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="head-left">
        <span class="tohfa-kpi-chip head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">bar_chart</span></span>
        <div>
          <h1 class="page-title">{{ S.PNL_TITLE }}</h1>
          <p class="page-subtitle">{{ tab() === 'summary' ? S.PNL_SUBTITLE_SUMMARY : S.PNL_SUBTITLE_WAREHOUSE }}</p>
        </div>
      </div>
      <div class="head-actions">
        <a class="tohfa-btn tohfa-btn-secondary" style="text-decoration: none;" routerLink="/payouts">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
        </a>
        <label class="select-wrap">
          <span class="visually-hidden">{{ S.PERIOD_LABEL }}</span>
          <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
          <select class="tohfa-input ctl" [ngModel]="period()" (ngModelChange)="setPeriod($event)">
            <option *ngFor="let p of periods" [ngValue]="p">{{ S.PERIOD[p] }}</option>
          </select>
        </label>
        <label class="select-wrap" *ngIf="tab() === 'warehouse'">
          <span class="visually-hidden">{{ S.ZONE_LABEL }}</span>
          <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>
          <select class="tohfa-input ctl" [ngModel]="zone()" (ngModelChange)="setZone($event)">
            <option value="">{{ S.ALL_ZONES }}</option>
            <option *ngFor="let z of zones" [value]="z">{{ z }}</option>
          </select>
        </label>
        <label class="select-wrap">
          <span class="visually-hidden">{{ S.WAREHOUSE_LABEL }}</span>
          <span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span>
          <select class="tohfa-input ctl" [ngModel]="warehouseId()" (ngModelChange)="setWarehouse($event)">
            <option value="">{{ S.ALL_WAREHOUSES }}</option>
            <option *ngFor="let w of warehouseOptions()" [value]="w.id">{{ w.name }}</option>
          </select>
        </label>
        <button *ngIf="tab() === 'warehouse' && canExport" type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="exportWarehouses()">
          <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.EXPORT }}
        </button>
      </div>
    </header>

    <ul class="kpis kpis-6" [attr.aria-label]="S.KPI_REGION" *ngIf="overview() as o">
      <li class="tohfa-kpi-card kpi"><span class="material-symbols-outlined icon" aria-hidden="true">payments</span><span class="kpi-label">{{ S.KPI_TOTAL_REVENUE }}</span><span class="kpi-value">{{ money(o.kpis.totalRevenue) }}</span></li>
      <li class="tohfa-kpi-card kpi"><span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span><span class="kpi-label">{{ S.KPI_COGS }}</span><span class="kpi-value">{{ money(o.kpis.cogs) }}</span></li>
      <li class="tohfa-kpi-card kpi"><span class="material-symbols-outlined icon" aria-hidden="true">trending_up</span><span class="kpi-label">{{ S.KPI_GROSS_PROFIT }}</span><span class="kpi-value">{{ money(o.kpis.grossProfit) }}</span></li>
      <li class="tohfa-kpi-card kpi"><span class="material-symbols-outlined icon" aria-hidden="true">receipt_long</span><span class="kpi-label">{{ S.KPI_OPEX }}</span><span class="kpi-value">{{ money(o.kpis.operatingExpenses) }}</span></li>
      <li class="tohfa-kpi-card kpi"><span class="material-symbols-outlined icon" aria-hidden="true">account_balance_wallet</span><span class="kpi-label">{{ S.KPI_NET_PROFIT }}</span><span class="kpi-value">{{ money(o.kpis.netProfit) }}</span></li>
      <li class="tohfa-kpi-card kpi"><span class="material-symbols-outlined icon" aria-hidden="true">percent</span><span class="kpi-label">{{ S.KPI_MARGIN }}</span><span class="kpi-value">{{ pct(o.kpis.marginTenths) }}</span></li>
    </ul>

    <div class="tabs" role="tablist" [attr.aria-label]="S.TABS_LABEL">
      <button type="button" role="tab" class="tab" [class.active]="tab() === 'summary'" [attr.aria-selected]="tab() === 'summary'" (click)="setTab('summary')">{{ S.TAB_SUMMARY }}</button>
      <button type="button" role="tab" class="tab" [class.active]="tab() === 'warehouse'" [attr.aria-selected]="tab() === 'warehouse'" (click)="setTab('warehouse')">{{ S.TAB_WAREHOUSE }}</button>
    </div>

    <!-- ===== Summary (32) ===== -->
    <div class="summary-grid" *ngIf="tab() === 'summary' && overview() as o" role="tabpanel">
      <section class="tohfa-card card statement-card">
        <div class="card-head">
          <h2 class="card-title">{{ S.STATEMENT_TITLE }}</h2>
          <button *ngIf="canExport" type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="exportStatement(o.statement)">
            <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.EXPORT }}
          </button>
        </div>
        <table class="statement">
          <thead><tr><th scope="col">{{ S.COL_PARTICULARS }}</th><th scope="col" class="amt">{{ S.COL_AMOUNT }}</th></tr></thead>
          <tbody>
            <tr *ngFor="let line of lines" [class.total]="line.kind === 'total'" [class.deduction]="line.kind === 'deduction'">
              <td>{{ line.label }}</td>
              <td class="amt">{{ line.kind === 'deduction' ? deduction(o.statement[line.key]) : money(o.statement[line.key]) }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <div class="right-col">
        <section class="tohfa-card card">
          <h2 class="card-title">{{ S.COMPARISON_TITLE }}</h2>
          <div class="compare">
            <div class="cmp-box cmp-now"><span class="lbl">{{ S.PERIOD_PAIR[period()][0] }}</span><span class="val">{{ money(o.comparison.current) }}</span></div>
            <span class="vs">{{ S.VS }}</span>
            <div class="cmp-box cmp-prev"><span class="lbl">{{ S.PERIOD_PAIR[period()][1] }}</span><span class="val">{{ money(o.comparison.previous) }}</span></div>
            <div class="change" [class.down]="(o.comparison.changeTenths ?? 0) < 0">
              <span class="val">
                <span class="material-symbols-outlined icon" aria-hidden="true">{{ (o.comparison.changeTenths ?? 0) < 0 ? 'arrow_downward' : 'arrow_upward' }}</span>
                {{ signedPct(o.comparison.changeTenths) }}
              </span>
              <span class="lbl">{{ S.VS_PREVIOUS }}</span>
            </div>
          </div>
        </section>

        <section class="tohfa-card card">
          <div class="card-head">
            <h2 class="card-title">{{ S.TREND_TITLE }}</h2>
            <div class="legend">
              <span><span class="dot dot-rev" aria-hidden="true"></span>{{ S.TREND_REVENUE }}</span>
              <span><span class="dot dot-exp" aria-hidden="true"></span>{{ S.TREND_EXPENSES }}</span>
            </div>
          </div>
          <tohfa-pnl-trend-chart [trend]="o.trend" />
        </section>
      </div>
    </div>

    <!-- ===== By Warehouse (67) ===== -->
    <section class="tohfa-card card table-card" *ngIf="tab() === 'warehouse'" role="tabpanel">
      <div class="card-head">
        <h2 class="card-title">{{ S.BY_WAREHOUSE_TITLE }}</h2>
        <div class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <label class="visually-hidden" for="pnl-search">{{ S.SEARCH }}</label>
          <input id="pnl-search" type="search" class="tohfa-input ctl" [placeholder]="S.PNL_SEARCH_PLACEHOLDER" [ngModel]="query()" (ngModelChange)="setQuery($event)" />
        </div>
      </div>
      <tohfa-data-table
        class="with-total"
        [embedded]="false"
        [headerTint]="true"
        [iconPager]="true"
        [alwaysShowPager]="true"
        [groupedFooter]="true"
        [columns]="columns"
        [rows]="tableRows()"
        [total]="total()"
        [page]="page()"
        [pageSize]="pageSize()"
        [footerLabel]="footer()"
        [prevLabel]="S.PREV_PAGE"
        [nextLabel]="S.NEXT_PAGE"
        [emptyMessage]="S.PNL_EMPTY"
        (pageChange)="goToPage($event)"
      >
        <ng-template tohfaCell="zone" let-row><span [class.zone]="!row._total" [class.strong]="row._total">{{ row.zone }}</span></ng-template>
        <ng-template tohfaCell="warehouse" let-row><span class="strong">{{ row.warehouse }}</span></ng-template>
        <ng-template tohfaCell="totalRevenue" let-row><span class="strong">{{ money(row.totalRevenue) }}</span></ng-template>
        <ng-template tohfaCell="grossProfit" let-row><span class="tohfa-badge tohfa-badge-success gp">{{ money(row.grossProfit) }}</span></ng-template>
        <ng-template tohfaCell="netProfit" let-row><span class="strong">{{ money(row.netProfit) }}</span></ng-template>
        <ng-template tohfaCell="margin" let-row><span class="strong">{{ row.margin }}</span></ng-template>
        <label tohfaTableFooter class="rows-per-page">
          {{ S.ROWS_PER_PAGE }}
          <select class="tohfa-input" [ngModel]="pageSize()" (ngModelChange)="setPageSize($event)">
            <option *ngFor="let n of pageSizes" [ngValue]="n">{{ n }}</option>
          </select>
        </label>
      </tohfa-data-table>
    </section>
  `,
})
export class PnlComponent implements OnInit {
  private readonly service = inject(FinanceReportsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly lines = LINES;
  readonly periods = this.service.pnlPeriods();
  readonly zones = this.service.pnlZones();
  readonly pageSizes = PAGE_SIZES;
  private readonly warehouses: readonly WarehouseOption[] = this.service.pnlWarehouses();

  // UI gating only; the export endpoints re-check `report.export.file` (BR-76).
  readonly canExport = this.rbac.can('report.export.file');

  readonly tab = signal<Tab>('summary');
  readonly period = signal<PnlPeriodId>('this_month');
  readonly zone = signal('');
  readonly warehouseId = signal('');
  readonly query = signal('');
  readonly page = signal(1);
  readonly pageSize = signal<number>(10);
  readonly overview = signal<PnlOverview | null>(null);
  readonly rows = signal<PnlWarehouseRow[]>([]);
  readonly total = signal(0);
  readonly totals = signal<{ row: PnlStatement; margin: number | null } | null>(null);

  readonly warehouseOptions = computed(() => this.warehouses.filter((w) => this.zone() === '' || w.zone === this.zone()));

  readonly columns: readonly Column[] = [
    { key: 'zone', header: S.COL_ZONE },
    { key: 'warehouse', header: S.COL_WAREHOUSE },
    { key: 'salesRevenue', header: S.COL_SALES, format: (v) => this.money(v) },
    { key: 'otherIncome', header: S.COL_OTHER_INCOME, format: (v) => this.money(v) },
    { key: 'totalRevenue', header: S.COL_TOTAL_REVENUE },
    { key: 'cogs', header: S.COL_COGS, format: (v) => this.money(v) },
    { key: 'grossProfit', header: S.COL_GROSS },
    { key: 'operatingExpenses', header: S.COL_OPEX, format: (v) => this.money(v) },
    { key: 'otherExpenses', header: S.COL_OTHER_EXP, format: (v) => this.money(v) },
    { key: 'netProfit', header: S.COL_NET },
    { key: 'margin', header: S.COL_MARGIN },
  ];

  /** The page's rows plus the Total row (always last; the table tints it). */
  readonly tableRows = computed<Row[]>(() => {
    const t = this.totals();
    const rows: Row[] = this.rows().map((r) => ({ ...r, margin: formatTenths(profitMarginTenths(r)) }));
    if (t && rows.length > 0) rows.push({ ...t.row, zone: S.TOTAL, warehouse: '', margin: formatTenths(t.margin), _total: true });
    return rows;
  });

  readonly footer = computed(() => {
    const b = pageBounds(this.page(), this.pageSize(), this.total());
    return S.showingRecords(b.first, b.last, this.total());
  });

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      this.tab.set(q.get('tab') === 'warehouse' ? 'warehouse' : 'summary');
    });
    this.reload();
  }

  setTab(tab: Tab): void {
    if (tab === 'summary' && this.zone() !== '') {
      // The Summary header has no zone select, so a zone chosen on By Warehouse would be invisible.
      this.zone.set('');
      this.reload();
    }
    void this.router.navigate([], { relativeTo: this.route, queryParams: { tab }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  setPeriod(p: PnlPeriodId): void {
    this.period.set(p);
    this.page.set(1);
    this.reload();
  }

  setZone(zone: string): void {
    this.zone.set(zone);
    if (this.warehouseId() !== '' && !this.warehouseOptions().some((w) => w.id === this.warehouseId())) this.warehouseId.set('');
    this.page.set(1);
    this.reload();
  }

  setWarehouse(id: string): void {
    this.warehouseId.set(id);
    this.page.set(1);
    this.reload();
  }

  setQuery(q: string): void {
    this.query.set(q);
    this.page.set(1);
    this.loadTable();
  }

  setPageSize(n: number): void {
    this.pageSize.set(n);
    this.page.set(1);
    this.loadTable();
  }

  goToPage(p: number): void {
    this.page.set(p);
    this.loadTable();
  }

  money(v: unknown): string {
    return typeof v === 'number' ? formatInr(v) : S.NOT_AVAILABLE;
  }

  deduction(v: number): string {
    return formatInrDeduction(v);
  }

  pct(t: number | null): string {
    return formatTenths(t);
  }

  signedPct(t: number | null): string {
    return formatTenths(t, true);
  }

  exportStatement(s: PnlStatement): void {
    const csv = buildCsv(
      [S.COL_PARTICULARS, S.COL_AMOUNT],
      LINES.map((l) => [l.label, csvMoney(l.kind === 'deduction' ? -s[l.key] : s[l.key])]),
    );
    downloadText(S.PNL_SUMMARY_CSV_FILE, csv);
  }

  exportWarehouses(): void {
    const t = this.totals();
    this.service
      .pnlExportRows({ ...this.scope(), query: this.query() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => {
        const line = (zone: string, wh: string, r: PnlStatement, margin: number | null): string[] => [
          zone,
          wh,
          csvMoney(r.salesRevenue),
          csvMoney(r.otherIncome),
          csvMoney(r.totalRevenue),
          csvMoney(r.cogs),
          csvMoney(r.grossProfit),
          csvMoney(r.operatingExpenses),
          csvMoney(r.otherExpenses),
          csvMoney(r.netProfit),
          formatTenths(margin),
        ];
        const body = rows.map((r) => line(r.zone, r.warehouse, r, profitMarginTenths(r)));
        if (t && rows.length > 0) body.push(line(S.TOTAL, '', t.row, t.margin));
        downloadText(
          S.PNL_CSV_FILE,
          buildCsv([S.COL_ZONE, S.COL_WAREHOUSE, S.COL_SALES, S.COL_OTHER_INCOME, S.COL_TOTAL_REVENUE, S.COL_COGS, S.COL_GROSS, S.COL_OPEX, S.COL_OTHER_EXP, S.COL_NET, S.COL_MARGIN], body),
        );
      });
  }

  private scope(): PnlScope {
    return { period: this.period(), zone: this.zone(), warehouseId: this.warehouseId() };
  }

  private reload(): void {
    this.service
      .pnlOverview(this.scope())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((o) => this.overview.set(o));
    this.loadTable();
  }

  private loadTable(): void {
    this.service
      .pnlByWarehouse({ ...this.scope(), query: this.query(), page: this.page(), pageSize: this.pageSize() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.rows.set(res.items);
        this.total.set(res.total);
        this.page.set(res.page);
        this.totals.set({ row: res.totals, margin: res.totalsMarginTenths });
      });
  }
}
