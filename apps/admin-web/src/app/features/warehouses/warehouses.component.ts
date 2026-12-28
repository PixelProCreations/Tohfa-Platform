/**
 * Warehouses list (route `/warehouses`): the web form of the Super Admin mobile Warehouse Overview
 * (six KPIs, then the warehouse comparison). Selecting a warehouse opens its stock list
 * (`/inventory/stock?warehouseId=<id>`).
 *
 * The page needs `warehouse.all.view` (GET /warehouses; BR-23 fixes four warehouses, so one page of
 * 100 holds them all). Every figure is its own request with its own permission and degrades alone:
 * a failed one shows the dash and Retry, one the role cannot read shows the dash and a note.
 * - Available stock, low stock, pending verification, discrepancies: `GET /admin/inventory/overview`
 *   (`inventory.batch.view`, BR-116).
 * - Batches, products: ACTIVE `GET /admin/batches` per warehouse (`inventory.batch.view`). The list
 *   has no total, so beyond one page the count is a lower bound ("100+").
 * - Pending transfer receipts, transfers: `GET /warehouse-transfers` totals
 *   (`transfer.inter_warehouse.view`, BR-102).
 * - Pending receipts: `GET /admin/goods-receipts?status=AWAITING_QC` (`inventory.goods_receipt.record`).
 * - Open discrepancies: `GET /admin/stock-verifications` (`inventory.stock_verification.perform`, BR-107).
 * - Capacity / utilization: `GET /warehouses/{id}/capacity` (`warehouse.own.view`, BR-66). The bar turns
 *   to the near-full colour at the configured `thresholdPercent` (BR-131), never at a constant.
 *
 * KPIs are network-wide and ignore the filters, as on mobile. Scoping is server-side (BR-30).
 *
 * SPEC GAP: mobile's card also prints "Updated", always as a dash: no endpoint returns a
 * per-warehouse update time, so the column is left out here.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, takeUntil, type Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
} from '../../shared/data-table/data-table.component';
import {
  barWidth,
  filterRows,
  formatPercent,
  locationOptions,
  pageRange,
  paginate,
  sortWarehouses,
  toRows,
  LOADING_FIGURES,
  type StatusFilter,
  type WarehouseListRow,
} from './warehouses-list.logic';
import {
  kpiFigures,
  sourceStatus,
  sumBatches,
  type Fetched,
  type KpiFigures,
  type OverviewLike,
  type WarehouseFigures,
} from './warehouse-overview.logic';
import { WAREHOUSES_STRINGS as S } from './warehouses.strings';
import { WarehousesService, type WarehouseItem } from './warehouses.service';

/** Rows per page. Four warehouses exist (BR-23); paging is kept for the shared table's footer. */
const PAGE_SIZE = 10;
/** `GET /warehouses` maximum page size. */
const LIST_LIMIT = 100;

/** The KPI tiles in mobile's order. */
const KPI_TILES: readonly { key: keyof KpiFigures; icon: string }[] = [
  { key: 'totalAvailable', icon: 'inventory_2' },
  { key: 'batches', icon: 'package_2' },
  { key: 'lowStock', icon: 'trending_down' },
  { key: 'pendingVerification', icon: 'fact_check' },
  { key: 'inTransit', icon: 'local_shipping' },
  { key: 'discrepancies', icon: 'warning' },
];

/** The rbac code of each per-warehouse figure's endpoint (docs/rbac.json). */
const FIGURE_CODES: Readonly<Record<keyof WarehouseFigures, string>> = {
  capacity: 'warehouse.own.view',
  batches: 'inventory.batch.view',
  pendingReceipts: 'inventory.goods_receipt.record',
  transfers: 'transfer.inter_warehouse.view',
  discrepancies: 'inventory.stock_verification.perform',
};

const FIGURE_KEYS = Object.keys(FIGURE_CODES) as (keyof WarehouseFigures)[];

@Component({
  selector: 'tohfa-warehouses',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-18);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      /* ---------- Header ---------- */
      .page-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .head-title {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .back-tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        flex: none;
        border: var(--border-card);
        border-radius: 10px;
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .head-chip {
        flex: none;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .head-chip .icon {
        font-size: var(--icon-nav);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .page-subtitle {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .page-head .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }

      /* ---------- KPI tiles (tinted, as the design draws them) ---------- */
      .kpis {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .kpi {
        display: flex;
        align-items: flex-start;
        gap: var(--space-10);
        min-width: 0;
        padding: var(--space-15) var(--space-16);
        border-radius: var(--r-card);
        border: 1px solid transparent;
      }
      .kpi .tohfa-kpi-chip {
        flex: none;
        background: transparent;
      }
      .kpi .tohfa-kpi-chip .icon {
        font-size: var(--icon-nav);
      }
      .kpi-label {
        display: block;
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }
      .kpi-value {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-kpi);
        font-weight: var(--fw-xbold);
        line-height: 1.1;
      }
      .kpi-hint {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .kpi-totalAvailable {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
      }
      .kpi-totalAvailable .tohfa-kpi-chip,
      .kpi-totalAvailable .kpi-value {
        color: var(--ok);
      }
      .kpi-batches,
      .kpi-inTransit {
        background: var(--info-bg);
        border-color: var(--info-bd);
      }
      .kpi-batches .tohfa-kpi-chip,
      .kpi-batches .kpi-value,
      .kpi-inTransit .tohfa-kpi-chip,
      .kpi-inTransit .kpi-value {
        color: var(--info);
      }
      .kpi-pendingVerification {
        background: var(--purple-bg);
        border-color: var(--purple-bd);
      }
      .kpi-pendingVerification .tohfa-kpi-chip,
      .kpi-pendingVerification .kpi-value {
        color: var(--purple);
      }
      .kpi-lowStock {
        background: var(--err-bg);
        border-color: var(--err-bd);
      }
      .kpi-lowStock .tohfa-kpi-chip,
      .kpi-lowStock .kpi-value {
        color: var(--err);
      }
      .kpi-discrepancies {
        background: var(--warn-bg);
        border-color: var(--warn-bd);
      }
      .kpi-discrepancies .tohfa-kpi-chip,
      .kpi-discrepancies .kpi-value {
        color: var(--warn);
      }

      .banner-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        margin: 0;
      }

      /* ---------- Filters ---------- */
      .filters {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 0.6fr);
        gap: var(--space-12);
        align-items: stretch;
      }
      .search {
        position: relative;
        display: flex;
        align-items: center;
      }
      .search .icon {
        position: absolute;
        left: var(--space-12);
        color: var(--tohfa-muted);
        font-size: var(--icon-input);
        pointer-events: none;
      }
      .search .tohfa-input {
        height: 100%;
        min-height: var(--tohfa-min-touch-target);
        padding-left: var(--space-32);
        border-radius: var(--tohfa-radius-input);
      }
      .select-box {
        display: flex;
        flex-direction: column;
        justify-content: center;
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-6) var(--space-12);
        background: var(--tohfa-surface);
        border: var(--border-input);
        border-radius: var(--tohfa-radius-input);
      }
      .select-box:focus-within {
        border-color: var(--tohfa-amber);
        box-shadow: var(--tohfa-focus-ring);
      }
      .select-box label {
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .select-box select {
        width: 100%;
        padding: 0;
        border: none;
        outline: none;
        background: transparent;
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .filters .refresh {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
        font-size: var(--fs-cell);
      }

      /* ---------- Table cells ---------- */
      .wh {
        display: inline-flex;
        align-items: center;
        gap: var(--space-10);
      }
      .wh .tohfa-kpi-chip {
        flex: none;
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .wh-name {
        display: block;
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      a.wh-name:hover,
      a.wh-name:focus-visible {
        color: var(--tohfa-amber-active);
        text-decoration: underline;
      }
      .wh-sub {
        display: block;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .util {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        /* The design draws every bar on one fixed-width track, about three touch targets wide. */
        width: calc(var(--tohfa-min-touch-target) * 3);
      }
      .util-value {
        font-weight: var(--fw-xbold);
      }
      .bar {
        height: var(--space-4);
        border-radius: var(--r-pill);
        background: var(--tohfa-divider);
        overflow: hidden;
      }
      .bar-fill {
        display: block;
        height: 100%;
        border-radius: var(--r-pill);
        background: var(--tohfa-amber);
      }
      .tone-ok .bar-fill {
        background: var(--ok);
      }
      .tone-near .bar-fill {
        background: var(--warn);
      }
      .tone-near .util-value {
        color: var(--warn);
      }
      .failed-text {
        color: var(--err);
      }
      .muted-text {
        color: var(--tohfa-muted);
      }
      .status::before {
        content: '';
        width: var(--space-6);
        height: var(--space-6);
        margin-right: var(--space-4);
        border-radius: var(--r-circle);
        background: currentColor;
      }
      .row-actions {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
      }
      .row-actions .tohfa-btn {
        padding: var(--space-4) var(--space-10);
        font-size: var(--fs-cap);
      }
      .row-actions .tohfa-btn .icon {
        font-size: var(--icon-row-action);
      }
      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .filters {
          grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="head-title">
        <a
          [routerLink]="fromDashboard() ? '/dashboard' : '/inventory'"
          class="back-tile"
          [attr.aria-label]="fromDashboard() ? 'Back to Dashboard' : 'Back to Inventory'"
          [attr.title]="fromDashboard() ? 'Back to Dashboard' : 'Back to Inventory'"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">warehouse</span>
        </span>
        <h1 class="page-title">{{ S.TITLE }}</h1>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-info" *ngIf="!allowed" role="status">{{ S.NO_ACCESS }}</p>
    <div class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="loadError()" role="alert">
      <span>{{ S.LOAD_ERROR }}</span>
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="load()">{{ S.RETRY }}</button>
    </div>
    <div class="tohfa-banner tohfa-banner-warning banner-row" *ngIf="sources().failed" role="alert">
      <span>{{ S.FIGURES_FAILED }}</span>
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="retryFigures()">{{ S.RETRY }}</button>
    </div>
    <p class="tohfa-banner tohfa-banner-info" *ngIf="sources().off" role="status">{{ S.FIGURES_NO_ACCESS }}</p>

    <ng-container *ngIf="allowed">
    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li *ngFor="let k of kpis()" class="kpi" [ngClass]="'kpi-' + k.key">
        <span class="tohfa-kpi-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value">{{ k.value }}</span>
          <span class="kpi-hint">{{ k.hint }}</span>
        </span>
      </li>
    </ul>

    <div class="filters">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="wh-search">{{ S.SEARCH_LABEL }}</label>
        <input
          id="wh-search"
          type="search"
          class="tohfa-input"
          [placeholder]="S.SEARCH_PLACEHOLDER"
          [ngModel]="query()"
          (ngModelChange)="query.set($event); page.set(1)"
        />
      </div>
      <div class="select-box">
        <label for="wh-status">{{ S.STATUS_LABEL }}</label>
        <select id="wh-status" [ngModel]="status()" (ngModelChange)="status.set($event); page.set(1)">
          <option value="">{{ S.ALL_STATUSES }}</option>
          <option value="ACTIVE">{{ S.ACTIVE }}</option>
          <option value="INACTIVE">{{ S.INACTIVE }}</option>
        </select>
      </div>
      <div class="select-box">
        <label for="wh-location">{{ S.LOCATION_LABEL }}</label>
        <select id="wh-location" [ngModel]="location()" (ngModelChange)="location.set($event); page.set(1)">
          <option value="">{{ S.ALL_LOCATIONS }}</option>
          <option *ngFor="let city of locations()" [value]="city">{{ city }}</option>
        </select>
      </div>
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber refresh" [disabled]="loading()" (click)="load()">
        <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.REFRESH }}
      </button>
    </div>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [rows]="pageRows()"
      [total]="filtered().length"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="emptyMessage()"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="name" let-row>
        <span class="wh">
          <span class="tohfa-kpi-chip" aria-hidden="true">
            <span class="material-symbols-outlined icon">warehouse</span>
          </span>
          <span>
            <a class="wh-name" routerLink="/inventory/stock" [queryParams]="{ warehouseId: row.id }">{{ row.name }}</a>
            <span class="wh-sub">{{ subtitle(row.type, row.city) }}</span>
          </span>
        </span>
      </ng-template>
      <ng-template tohfaCell="code" let-row>
        <span class="tohfa-badge tohfa-badge-sm tohfa-badge-amber-tint">{{ row.code }}</span>
      </ng-template>
      <ng-template tohfaCell="capacity" let-row>
        <span *ngIf="row.capacityFailed; else capacityOk" class="failed-text">{{ S.CAPACITY_FAILED }}</span>
        <ng-template #capacityOk>
          <span class="util" [ngClass]="'tone-' + row.tone" [attr.title]="row.tone === 'near' ? S.NEAR_FULL : null">
            <span>{{ row.capacity }} · <span class="util-value">{{ pct(row.utilization) }}</span></span>
            <span *ngIf="row.utilization !== null" class="bar" aria-hidden="true">
              <span class="bar-fill" [style.width.%]="bar(row.utilization)"></span>
            </span>
          </span>
        </ng-template>
      </ng-template>
      <ng-template tohfaCell="isActive" let-row>
        <span class="tohfa-badge tohfa-badge-sm status" [ngClass]="row.isActive ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
          {{ row.isActive ? S.ACTIVE : S.INACTIVE }}
        </span>
      </ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions">
          <a
            class="tohfa-btn tohfa-btn-outline-amber"
            routerLink="/inventory/stock"
            [queryParams]="{ warehouseId: row.id }"
            [attr.aria-label]="S.viewWarehouse(asText(row.name))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">inventory_2</span>{{ S.VIEW }}
          </a>
        </span>
      </ng-template>
    </tohfa-data-table>
    </ng-container>
  `,
})
export class WarehousesComponent implements OnInit {
  private readonly warehousesService = inject(WarehousesService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly fromDashboard = signal(false);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;

  // UI gating only; every call is re-checked by the API's requirePermission.
  readonly allowed = this.rbac.can('warehouse.all.view');

  readonly columns: readonly Column[] = [
    { key: 'name', header: S.COL_NAME },
    { key: 'code', header: S.COL_CODE },
    { key: 'capacity', header: S.COL_CAPACITY },
    { key: 'products', header: S.COL_PRODUCTS, align: 'right' },
    { key: 'batches', header: S.COL_BATCHES, align: 'right' },
    { key: 'available', header: S.COL_AVAILABLE, align: 'right' },
    { key: 'pendingReceipts', header: S.COL_PENDING_RECEIPTS, align: 'right' },
    { key: 'transfers', header: S.COL_TRANSFERS, align: 'right' },
    { key: 'discrepancies', header: S.COL_DISCREPANCIES, align: 'right' },
    { key: 'isActive', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  readonly warehouses = signal<WarehouseItem[]>([]);
  readonly overview = signal<Fetched<OverviewLike>>({ status: 'loading' });
  readonly inTransit = signal<Fetched<number>>({ status: 'loading' });
  readonly figures = signal<Readonly<Record<string, WarehouseFigures>>>({});
  readonly loading = signal(false);
  readonly loadError = signal(false);

  readonly query = signal('');
  readonly status = signal<StatusFilter>('');
  readonly location = signal('');
  readonly page = signal(1);

  readonly rows = computed(() => toRows(this.warehouses(), this.overview(), this.figures()));
  readonly locations = computed(() => locationOptions(this.warehouses()));
  readonly filtered = computed(() =>
    filterRows(this.rows(), { query: this.query(), status: this.status(), location: this.location() }),
  );
  readonly pageRows = computed(() => paginate(this.filtered(), this.page(), PAGE_SIZE));

  readonly footer = computed(() => {
    const total = this.filtered().length;
    const { first, last } = pageRange(total, this.page(), PAGE_SIZE);
    return S.footer(first, last, total);
  });

  /** Network-wide: the filters narrow the table only. */
  readonly kpis = computed(() => {
    // Before the list answers there is nothing to sum, which must read as loading rather than 0.
    const batches: ReturnType<typeof sumBatches> = this.loadError()
      ? { status: 'failed' }
      : this.loading()
        ? { status: 'loading' }
        : sumBatches(this.warehouses().map((w) => (this.figures()[w.id] ?? LOADING_FIGURES).batches));
    const values = kpiFigures(this.overview(), this.inTransit(), batches);
    return KPI_TILES.map((t) => ({ ...t, ...S.KPI[t.key], value: values[t.key] }));
  });

  readonly sources = computed(() =>
    sourceStatus([
      this.overview(),
      this.inTransit(),
      ...Object.values(this.figures()).flatMap((f) => FIGURE_KEYS.map((k) => f[k])),
    ]),
  );

  readonly emptyMessage = computed(() => {
    if (this.loading()) return S.LOADING;
    if (this.loadError()) return S.LOAD_ERROR;
    return this.warehouses().length === 0 ? S.EMPTY : S.NO_MATCH;
  });

  /** Cancels the previous load's requests, so a slow old answer never overwrites a newer one. */
  private readonly reload$ = new Subject<void>();

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => this.fromDashboard.set(params.get('from') === 'dashboard'));
    if (this.allowed) this.load();
  }

  load(): void {
    this.reload$.next();
    this.loading.set(true);
    this.loadError.set(false);
    this.figures.set({});
    this.loadOverview();
    this.loadInTransit();
    this.warehousesService
      .list({ pageSize: LIST_LIMIT })
      .pipe(takeUntil(this.reload$), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ items }) => {
          this.figures.set(Object.fromEntries(items.map((w) => [w.id, LOADING_FIGURES])));
          this.warehouses.set(sortWarehouses(items));
          this.page.set(1);
          this.loading.set(false);
          for (const w of items) for (const key of FIGURE_KEYS) this.loadFigure(w.id, key);
        },
        error: () => {
          this.warehouses.set([]);
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  /** Re-reads only the figures that failed. */
  retryFigures(): void {
    if (this.overview().status === 'failed') this.loadOverview();
    if (this.inTransit().status === 'failed') this.loadInTransit();
    for (const [id, f] of Object.entries(this.figures())) {
      for (const key of FIGURE_KEYS) if (f[key].status === 'failed') this.loadFigure(id, key);
    }
  }

  private loadOverview(): void {
    this.track('inventory.batch.view', () => this.warehousesService.overview(), (f) => this.overview.set(f));
  }

  private loadInTransit(): void {
    this.track('transfer.inter_warehouse.view', () => this.warehousesService.inTransitTotal(), (f) => this.inTransit.set(f));
  }

  private loadFigure(id: string, key: keyof WarehouseFigures): void {
    const api = this.warehousesService;
    switch (key) {
      case 'capacity':
        return this.track(FIGURE_CODES[key], () => api.capacity(id), (capacity) => this.patch(id, { capacity }));
      case 'batches':
        return this.track(FIGURE_CODES[key], () => api.batchFigures(id), (batches) => this.patch(id, { batches }));
      case 'pendingReceipts':
        return this.track(FIGURE_CODES[key], () => api.pendingReceipts(id), (pendingReceipts) => this.patch(id, { pendingReceipts }));
      case 'transfers':
        return this.track(FIGURE_CODES[key], () => api.openTransfers(id), (transfers) => this.patch(id, { transfers }));
      case 'discrepancies':
        return this.track(FIGURE_CODES[key], () => api.openDiscrepancies(id), (discrepancies) => this.patch(id, { discrepancies }));
    }
  }

  private patch(id: string, change: Partial<WarehouseFigures>): void {
    this.figures.update((all) => ({ ...all, [id]: { ...(all[id] ?? LOADING_FIGURES), ...change } }));
  }

  /** Runs one read and reports its state; without the permission nothing is requested. */
  private track<T>(code: string, read: () => Observable<T>, set: (state: Fetched<T>) => void): void {
    if (!this.rbac.can(code)) {
      set({ status: 'off' });
      return;
    }
    set({ status: 'loading' });
    read()
      .pipe(takeUntil(this.reload$), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => set({ status: 'ok', data }),
        error: () => set({ status: 'failed' }),
      });
  }

  // The shared table hands templates `Row` (values typed `unknown`); these narrow them back.

  subtitle(type: unknown, city: unknown): string {
    const label = type === 'MAIN' || type === 'SUB' ? S.TYPE[type as WarehouseListRow['type']] : '';
    return S.subtitle(label, typeof city === 'string' && city ? city : null);
  }

  pct(value: unknown): string {
    return typeof value === 'number' ? S.percent(formatPercent(value)) : S.DASH;
  }

  bar(value: unknown): number {
    return barWidth(typeof value === 'number' ? value : null);
  }

  /** Template rows are `unknown`-typed by the shared table; strings for aria labels. */
  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }
}
