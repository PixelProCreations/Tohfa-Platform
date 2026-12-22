/**
 * Inventory & Warehouse → Stock Overview (design SA-M9-S20): one product across all four
 * warehouses (BR-23), with low per-warehouse figures highlighted.
 *
 * DATA IS MOCK for now, served by `StockOverviewService` (see that file for the real
 * docs/openapi.yaml endpoints and the spec gaps). Filters, search, reset and paging run on the
 * loaded rows through stock-overview.logic.ts; they are convenience only — what a role may see is
 * decided server-side (BR-30).
 *
 * Filters are drafted in the controls and take effect on "Apply Filters" (or Enter in the search
 * box), as the design's explicit Apply / Reset buttons imply.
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
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { formatKg, parseKgToGrams } from './inventory-dashboard.logic';
import {
  EMPTY_OVERVIEW_FILTER,
  filterOverviewRows,
  pageRange,
  pageRows,
  toOverviewRows,
  type OverviewCell,
  type OverviewFilter,
  type OverviewProduct,
  type OverviewRow,
  type OverviewWarehouse,
  type RowStatus,
} from './stock-overview.logic';
import {
  StockOverviewService,
  type StockOverviewCategory,
  type StockOverviewSummary,
} from './stock-overview.service';
import { STOCK_OVERVIEW_STRINGS as S } from './stock-overview.strings';

/** Rows per page (the design shows ten). */
const PAGE_SIZE = 10;
/** Page buttons shown (the design shows three). */
const PAGE_WINDOW = 3;
/** Warehouse columns are fixed keys: there are exactly four warehouses (BR-23). */
const WAREHOUSE_KEYS = ['wh0', 'wh1', 'wh2', 'wh3'] as const;
type WarehouseKey = (typeof WAREHOUSE_KEYS)[number];

const STATUSES: readonly RowStatus[] = ['IN_STOCK', 'LOW_STOCK', 'OUT_OF_STOCK'];

type TableRow = {
  sno: number;
  id: string;
  name: string;
  unit: OverviewRow['unit'];
  totalGrams: number;
} & Partial<Record<WarehouseKey, OverviewCell>>;

interface Kpi {
  icon: string;
  label: string;
  value: string;
  tone: 'plain' | 'success' | 'danger';
}

@Component({
  selector: 'tohfa-stock-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Header ---------- */
      .page-head {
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

      /* ---------- KPI tiles ---------- */
      .kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .kpi {
        flex-direction: row;
        align-items: center;
        gap: var(--space-14);
        min-width: 0;
        padding: var(--space-20) var(--space-16);
      }
      .kpi .tohfa-kpi-chip {
        flex: none;
        width: var(--space-32);
        height: var(--space-32);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .kpi-label {
        display: block;
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }
      .kpi-value {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.1;
      }
      .kpi.success {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
      }
      .kpi.success .tohfa-kpi-chip {
        background: var(--tohfa-surface);
        color: var(--ok);
      }
      .kpi.success .kpi-label,
      .kpi.success .kpi-value {
        color: var(--ok);
      }
      .kpi.danger {
        background: var(--err-bg);
        border-color: var(--err-bd);
      }
      .kpi.danger .tohfa-kpi-chip {
        background: var(--tohfa-surface);
        color: var(--err);
      }
      .kpi.danger .kpi-label,
      .kpi.danger .kpi-value {
        color: var(--err);
      }

      /* ---------- Filters ---------- */
      .filters {
        display: grid;
        grid-template-columns: minmax(0, 1.5fr) repeat(3, minmax(0, 1fr)) auto auto;
        align-items: center;
        gap: var(--space-10);
      }
      .filters .tohfa-input {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }
      .search {
        position: relative;
        display: flex;
        align-items: center;
      }
      .search .icon {
        position: absolute;
        left: var(--space-12);
        color: var(--tohfa-slate);
        pointer-events: none;
      }
      .search .tohfa-input {
        padding-left: var(--space-32);
        font-weight: var(--fw-regular);
      }
      .filters .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
        white-space: nowrap;
      }
      .reset {
        color: var(--tohfa-ink);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      /* ---------- Table ---------- */
      .sno {
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }
      .product {
        display: inline-flex;
        align-items: center;
        gap: var(--space-10);
      }
      .thumb {
        flex: none;
        background: var(--tohfa-surface);
        border: var(--border-card);
        color: var(--tohfa-muted);
      }
      .thumb .icon {
        font-size: var(--icon-row-action);
      }
      .product-name {
        font-weight: var(--fw-xbold);
      }
      .unit {
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .qty {
        font-weight: var(--fw-bold);
      }
      .qty.low {
        color: var(--tohfa-amber-active);
      }
      .qty.out {
        color: var(--err);
      }
      .total {
        font-weight: var(--fw-xbold);
      }
      .row-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4);
        border-radius: var(--r-xs);
        color: var(--tohfa-slate);
      }
      .row-icon:hover {
        background: var(--tohfa-page);
        color: var(--tohfa-brown);
        text-decoration: none;
      }
      .row-icon .icon {
        font-size: var(--icon-row-action);
      }

      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .filters {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <a routerLink="/inventory" class="back-tile" [attr.aria-label]="S.BACK_LABEL" [title]="S.BACK">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
      </a>
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">stacks</span>
      </span>
      <h1 class="page-title">{{ S.TITLE }}</h1>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.LOAD_ERROR }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()" [class.success]="k.tone === 'success'" [class.danger]="k.tone === 'danger'">
        <span class="tohfa-kpi-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value">{{ k.value }}</span>
        </span>
      </li>
    </ul>

    <form class="filters" role="search" [attr.aria-label]="S.FILTERS_REGION" (ngSubmit)="apply()">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="so-search">{{ S.SEARCH_LABEL }}</label>
        <input
          id="so-search"
          name="query"
          type="search"
          class="tohfa-input"
          [placeholder]="S.SEARCH_PLACEHOLDER"
          [ngModel]="draft().query"
          (ngModelChange)="patchDraft({ query: $event })"
        />
      </div>
      <label class="visually-hidden" for="so-warehouse">{{ S.FILTER_WAREHOUSE }}</label>
      <select
        id="so-warehouse"
        name="warehouseId"
        class="tohfa-input"
        [ngModel]="draft().warehouseId"
        (ngModelChange)="patchDraft({ warehouseId: $event })"
      >
        <option value="">{{ S.ALL_WAREHOUSES }}</option>
        <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
      </select>
      <label class="visually-hidden" for="so-category">{{ S.FILTER_CATEGORY }}</label>
      <select
        id="so-category"
        name="categoryId"
        class="tohfa-input"
        [ngModel]="draft().categoryId"
        (ngModelChange)="patchDraft({ categoryId: $event })"
      >
        <option value="">{{ S.ALL_CATEGORIES }}</option>
        <option *ngFor="let c of categories()" [value]="c.id">{{ c.name }}</option>
      </select>
      <label class="visually-hidden" for="so-status">{{ S.FILTER_STATUS }}</label>
      <select
        id="so-status"
        name="status"
        class="tohfa-input"
        [ngModel]="draft().status"
        (ngModelChange)="setDraftStatus($event)"
      >
        <option value="">{{ S.STOCK_STATUS }}</option>
        <option *ngFor="let st of statuses" [value]="st">{{ S.STATUS[st] }}</option>
      </select>
      <button type="submit" class="tohfa-btn tohfa-btn-primary">
        <span class="material-symbols-outlined icon" aria-hidden="true">filter_alt</span>{{ S.APPLY }}
      </button>
      <button type="button" class="tohfa-btn tohfa-btn-secondary reset" (click)="reset()">
        <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.RESET }}
      </button>
    </form>

    <tohfa-data-table
      [columns]="columns()"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [detachedFooter]="true"
      [pageWindowSize]="pageWindow"
      [rows]="tableRows()"
      [total]="filtered().length"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="sno" let-row><span class="sno">{{ row.sno }}</span></ng-template>
      <ng-template tohfaCell="name" let-row>
        <span class="product">
          <span class="tohfa-kpi-chip thumb" role="img" [attr.aria-label]="S.PRODUCT_IMAGE">
            <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
          </span>
          <a class="product-name" [routerLink]="['/inventory/crops', row.id]" style="color: inherit; text-decoration: none;">{{ row.name }}</a>
        </span>
      </ng-template>
      <ng-template tohfaCell="unit" let-row><span class="unit">{{ unitLabel(row) }}</span></ng-template>
      <ng-template tohfaCell="wh0" let-row><ng-container *ngTemplateOutlet="qty; context: { $implicit: cell(row, 'wh0') }"></ng-container></ng-template>
      <ng-template tohfaCell="wh1" let-row><ng-container *ngTemplateOutlet="qty; context: { $implicit: cell(row, 'wh1') }"></ng-container></ng-template>
      <ng-template tohfaCell="wh2" let-row><ng-container *ngTemplateOutlet="qty; context: { $implicit: cell(row, 'wh2') }"></ng-container></ng-template>
      <ng-template tohfaCell="wh3" let-row><ng-container *ngTemplateOutlet="qty; context: { $implicit: cell(row, 'wh3') }"></ng-container></ng-template>
      <ng-template tohfaCell="totalGrams" let-row><span class="total">{{ kg(row.totalGrams) }}</span></ng-template>
      <ng-template tohfaCell="id" let-row>
        <a
          *ngIf="canViewLedger"
          routerLink="/inventory/stock"
          class="row-icon"
          [attr.aria-label]="S.rowActions(asText(row.name))"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
        </a>
      </ng-template>
    </tohfa-data-table>

    <ng-template #qty let-c>
      <span
        *ngIf="c; else noCell"
        class="qty"
        [class.low]="c.status === 'LOW'"
        [class.out]="c.status === 'OUT'"
        [attr.title]="c.status === 'LOW' ? S.LOW_HINT : c.status === 'OUT' ? S.OUT_HINT : null"
      >{{ kg(c.grams) }}</span>
      <ng-template #noCell>{{ S.NOT_AVAILABLE }}</ng-template>
    </ng-template>
  `,
})
export class StockOverviewComponent implements OnInit {
  private readonly service = inject(StockOverviewService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;
  readonly statuses = STATUSES;

  // UI gating only; the API re-checks every call with requirePermission.
  readonly canViewLedger = this.rbac.can('inventory.stock_ledger.view_own');

  readonly summary = signal<StockOverviewSummary | null>(null);
  readonly warehouses = signal<readonly OverviewWarehouse[]>([]);
  readonly categories = signal<readonly StockOverviewCategory[]>([]);
  readonly products = signal<readonly OverviewProduct[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);

  /** What the controls show; becomes `applied` on Apply Filters. */
  readonly draft = signal<OverviewFilter>({ ...EMPTY_OVERVIEW_FILTER });
  readonly applied = signal<OverviewFilter>({ ...EMPTY_OVERVIEW_FILTER });
  readonly page = signal(1);

  readonly rows = computed(() => toOverviewRows(this.products(), this.warehouses()));
  readonly filtered = computed(() => filterOverviewRows(this.rows(), this.applied()));

  readonly tableRows = computed<Row[]>(() => {
    const first = pageRange(this.page(), PAGE_SIZE, this.filtered().length).first;
    return pageRows(this.filtered(), this.page(), PAGE_SIZE).map((r, i): TableRow => {
      const row: TableRow = { sno: first + i, id: r.id, name: r.name, unit: r.unit, totalGrams: r.totalGrams };
      WAREHOUSE_KEYS.forEach((key, w) => {
        const c = r.cells[w];
        if (c !== undefined) row[key] = c;
      });
      return row;
    });
  });

  readonly footer = computed(() => {
    const total = this.filtered().length;
    const { first, last } = pageRange(this.page(), PAGE_SIZE, total);
    return S.showing(first, last, total);
  });

  readonly columns = computed<readonly Column[]>(() => [
    { key: 'sno', header: S.COL_SNO },
    { key: 'name', header: S.COL_PRODUCT },
    { key: 'unit', header: S.COL_UNIT },
    ...this.warehouses()
      .slice(0, WAREHOUSE_KEYS.length)
      .map((w, i): Column => ({ key: WAREHOUSE_KEYS[i] ?? 'wh0', header: S.warehouseHeader(w.name, w.code) })),
    { key: 'totalGrams', header: S.COL_TOTAL },
    { key: 'id', header: '' },
  ]);

  readonly kpis = computed<Kpi[]>(() => {
    const s = this.summary();
    const dash = S.NOT_AVAILABLE;
    const totalGrams = s === null ? null : parseKgToGrams(s.totalStockKg);
    return [
      { icon: 'inventory_2', label: S.KPI_TOTAL_PRODUCTS, value: s === null ? dash : S.count(s.totalProducts), tone: 'plain' },
      { icon: 'home', label: S.KPI_WAREHOUSES, value: s === null ? dash : S.count(s.warehouseCount), tone: 'plain' },
      { icon: 'stacks', label: S.KPI_TOTAL_STOCK, value: totalGrams === null ? dash : this.kg(totalGrams), tone: 'success' },
      { icon: 'inventory_2', label: S.KPI_LOW_STOCK, value: s === null ? dash : S.count(s.lowStockItems), tone: 'danger' },
    ];
  });

  ngOnInit(): void {
    forkJoin({
      summary: this.service.getSummary(),
      warehouses: this.service.listWarehouses(),
      categories: this.service.listCategories(),
      products: this.service.listProducts(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          this.summary.set(d.summary);
          this.warehouses.set(d.warehouses);
          this.categories.set(d.categories);
          this.products.set(d.products);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(true);
        },
      });
  }

  patchDraft(patch: Partial<Omit<OverviewFilter, 'status'>>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  setDraftStatus(value: string): void {
    const status = STATUSES.find((s) => s === value) ?? '';
    this.draft.update((d) => ({ ...d, status }));
  }

  apply(): void {
    this.applied.set({ ...this.draft() });
    this.page.set(1);
  }

  reset(): void {
    this.draft.set({ ...EMPTY_OVERVIEW_FILTER });
    this.applied.set({ ...EMPTY_OVERVIEW_FILTER });
    this.page.set(1);
  }

  cell(row: Row, key: WarehouseKey): OverviewCell | null {
    return (row as TableRow)[key] ?? null;
  }

  unitLabel(row: Row): string {
    return S.UNIT[(row as TableRow).unit];
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NOT_AVAILABLE;
  }

  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }
}
