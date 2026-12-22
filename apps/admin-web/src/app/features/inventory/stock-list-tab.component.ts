/**
 * Inventory shell → Stock tab body (design 25 "Stock List"): filter row and the stock table. The
 * KPI tiles, Export and Add Stock live in the shell header, above the tab row; Export calls
 * `exportCsv()` here so it exports what the filters show.
 *
 * DATA IS MOCK, served by StockTabsService. Filters are drafted in the controls and take effect on
 * "Filter" (or Enter in the search box); Reset clears both. Filtering is convenience only — what a
 * role may see is decided server-side (BR-30).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { formatKg } from './inventory-dashboard.logic';
import {
  EMPTY_STOCK_FILTER,
  PAGE_SIZE_OPTIONS,
  filterStockRows,
  formatDateTime,
  pageRange,
  pageRows,
  toCsv,
  toStockRows,
  type StockFilter,
  type StockHealth,
  type StockItem,
  type StockRow,
  type StockWarehouse,
} from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

const HEALTHS: readonly StockHealth[] = ['HEALTHY', 'LOW', 'OUT'];
const HEALTH_TONE: Readonly<Record<StockHealth, string>> = { HEALTHY: 'ok', LOW: 'err', OUT: 'err' };

@Component({
  selector: 'tohfa-stock-list-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      :host { display: flex; flex-direction: column; gap: var(--space-16); }
      .filters {
        grid-template-columns: minmax(0, 1.6fr) repeat(3, minmax(0, 1fr)) auto auto;
      }
      @media (max-width: 1200px) {
        .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `,
  ],
  template: `
    <form class="filters" role="search" [attr.aria-label]="S.FILTERS_REGION" (ngSubmit)="apply()">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="sl-search">{{ S.SEARCH_STOCK_LABEL }}</label>
        <input id="sl-search" name="query" type="search" class="tohfa-input" [placeholder]="S.SEARCH_STOCK"
          [ngModel]="draft().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <label class="visually-hidden" for="sl-wh">{{ S.COL_WAREHOUSE }}</label>
      <select id="sl-wh" name="warehouseId" class="tohfa-input" [ngModel]="draft().warehouseId" (ngModelChange)="patch({ warehouseId: $event })">
        <option value="">{{ S.ALL_WAREHOUSES }}</option>
        <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
      </select>
      <label class="visually-hidden" for="sl-grade">{{ S.COL_GRADE }}</label>
      <select id="sl-grade" name="grade" class="tohfa-input" [ngModel]="draft().grade" (ngModelChange)="patch({ grade: $event })">
        <option value="">{{ S.ALL_GRADES }}</option>
        <option *ngFor="let g of grades()" [value]="g">{{ S.grade(g) }}</option>
      </select>
      <label class="visually-hidden" for="sl-status">{{ S.STATUS_FILTER_LABEL }}</label>
      <select id="sl-status" name="health" class="tohfa-input" [ngModel]="draft().health" (ngModelChange)="setHealth($event)">
        <option value="">{{ S.STATUS_ALL }}</option>
        <option *ngFor="let h of healths" [value]="h">{{ S.statusOption(h) }}</option>
      </select>
      <button type="submit" class="tohfa-btn tohfa-btn-primary">
        <span class="material-symbols-outlined icon" aria-hidden="true">filter_alt</span>{{ S.FILTER }}
      </button>
      <button type="button" class="tohfa-btn btn-plain" (click)="reset()">
        <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.RESET }}
      </button>
    </form>

    <tohfa-data-table
      [columns]="columns"
      [rows]="tableRows()"
      [total]="filtered().length"
      [page]="page()"
      [pageSize]="pageSize()"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [groupedFooter]="true"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="S.NO_STOCK"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="sno" let-row><span class="sno">{{ row.sno }}</span></ng-template>
      <ng-template tohfaCell="cropName" let-row>
        <span class="product">
          <span class="thumb" role="img" [attr.aria-label]="S.PRODUCT_IMAGE">
            <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
          </span>
          <a class="product-name" [routerLink]="['/inventory/crops', row.cropId]" [queryParams]="{ grade: row.grade, warehouseId: row.warehouseId }" style="color: inherit; text-decoration: none;">
            {{ row.cropName }}
          </a>
        </span>
      </ng-template>
      <ng-template tohfaCell="grade" let-row><span class="muted">{{ S.grade(row.grade) }}</span></ng-template>
      <ng-template tohfaCell="warehouseName" let-row>
        <span class="wh" [class.main]="isMain(row.warehouseId)">{{ row.warehouseName }}</span>
      </ng-template>
      <ng-template tohfaCell="availableGrams" let-row><span class="strong">{{ kg(row.availableGrams) }}</span></ng-template>
      <ng-template tohfaCell="reservedGrams" let-row><span class="strong">{{ kg(row.reservedGrams) }}</span></ng-template>
      <ng-template tohfaCell="allocatedGrams" let-row><span class="strong">{{ kg(row.allocatedGrams) }}</span></ng-template>
      <ng-template tohfaCell="health" let-row>
        <span class="pill" [ngClass]="tone(row.health)">{{ S.health(row.health) }}</span>
      </ng-template>
      <ng-template tohfaCell="lastUpdatedAt" let-row><span class="muted">{{ when(row.lastUpdatedAt) }}</span></ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="actions">
          <a class="row-icon" [routerLink]="['/inventory/crops', row.cropId]" [queryParams]="{ grade: row.grade, warehouseId: row.warehouseId }"
            [attr.aria-label]="S.VIEW" [attr.title]="S.VIEW">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </a>
          <a *ngIf="canCount" class="row-icon edit" routerLink="/inventory/stock/count" [queryParams]="{ warehouseId: row.warehouseId, productId: row.id }" [attr.aria-label]="S.ADJUST" [attr.title]="S.ADJUST">
            <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>
          </a>
          <button type="button" class="row-icon" [attr.aria-label]="S.MORE" [attr.aria-expanded]="openMenu() === row.id" (click)="toggleMenu(row.id)">
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <span class="menu" *ngIf="openMenu() === row.id" role="menu">
            <a *ngIf="canLedger" role="menuitem" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger' }">{{ S.VIEW_LEDGER }}</a>
            <a *ngIf="canCount" role="menuitem" routerLink="/inventory/stock" [queryParams]="{ tab: 'verify' }">{{ S.VERIFY_STOCK }}</a>
          </span>
        </span>
      </ng-template>

      <select tohfaTableFooterEnd class="per-page" [attr.aria-label]="S.PER_PAGE_LABEL" [ngModel]="pageSize()" (ngModelChange)="setPageSize($event)">
        <option *ngFor="let n of pageSizes" [ngValue]="n">{{ S.perPage(n) }}</option>
      </select>
    </tohfa-data-table>
  `,
})
export class StockListTabComponent implements OnInit {
  private readonly service = inject(StockTabsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly healths = HEALTHS;
  readonly pageSizes = PAGE_SIZE_OPTIONS;

  // UI gating only; the API re-checks every call with requirePermission.
  readonly canCount = this.rbac.can('inventory.stock_verification.perform');
  readonly canLedger = this.rbac.can('inventory.stock_ledger.view_own') || this.rbac.can('inventory.stock_ledger.view_all');

  readonly items = signal<readonly StockItem[]>([]);
  readonly threshold = signal<string | null>(null);
  readonly warehouses = signal<readonly StockWarehouse[]>([]);
  readonly grades = signal<readonly string[]>([]);
  readonly draft = signal<StockFilter>({ ...EMPTY_STOCK_FILTER });
  readonly applied = signal<StockFilter>({ ...EMPTY_STOCK_FILTER });
  readonly page = signal(1);
  readonly pageSize = signal(PAGE_SIZE_OPTIONS[0] ?? 10);
  readonly openMenu = signal<string | null>(null);

  readonly rows = computed(() => toStockRows(this.items(), this.threshold()));
  readonly filtered = computed(() => filterStockRows(this.rows(), this.applied()));
  readonly tableRows = computed<Row[]>(() => {
    const first = pageRange(this.page(), this.pageSize(), this.filtered().length).first;
    return pageRows(this.filtered(), this.page(), this.pageSize()).map((r, i) => ({ ...r, sno: first + i }));
  });
  readonly footer = computed(() => {
    const total = this.filtered().length;
    const { first, last } = pageRange(this.page(), this.pageSize(), total);
    return S.showingProducts(first, last, total);
  });

  readonly columns: readonly Column[] = [
    { key: 'sno', header: S.COL_SNO },
    { key: 'cropName', header: S.COL_PRODUCT_CROP },
    { key: 'grade', header: S.COL_GRADE },
    { key: 'warehouseName', header: S.COL_WAREHOUSE },
    { key: 'availableGrams', header: S.COL_AVAILABLE },
    { key: 'reservedGrams', header: S.COL_RESERVED },
    { key: 'allocatedGrams', header: S.COL_ALLOCATED },
    { key: 'health', header: S.COL_STOCK_STATUS },
    { key: 'lastUpdatedAt', header: S.COL_LAST_UPDATED },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    forkJoin({
      items: this.service.listStock(),
      threshold: this.service.getLowStockThresholdKg(),
      warehouses: this.service.listWarehouses(),
      grades: this.service.listGrades(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((d) => {
        this.items.set(d.items);
        this.threshold.set(d.threshold);
        this.warehouses.set(d.warehouses);
        this.grades.set(d.grades);
      });
  }

  patch(p: Partial<Omit<StockFilter, 'health'>>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  setHealth(value: string): void {
    const health = HEALTHS.find((h) => h === value) ?? '';
    this.draft.update((d) => ({ ...d, health }));
  }

  apply(): void {
    this.applied.set({ ...this.draft() });
    this.page.set(1);
  }

  reset(): void {
    this.draft.set({ ...EMPTY_STOCK_FILTER });
    this.applied.set({ ...EMPTY_STOCK_FILTER });
    this.page.set(1);
  }

  setPageSize(n: number): void {
    this.pageSize.set(n);
    this.page.set(1);
  }

  toggleMenu(id: string): void {
    this.openMenu.update((cur) => (cur === id ? null : id));
  }

  /** Downloads the filtered rows as CSV. Client-side only; no API call. */
  exportCsv(): void {
    const lines: string[][] = [
      [S.COL_SNO, S.COL_PRODUCT_CROP, S.COL_GRADE, S.COL_WAREHOUSE, S.COL_AVAILABLE, S.COL_RESERVED, S.COL_ALLOCATED, S.COL_STOCK_STATUS, S.COL_LAST_UPDATED],
      ...this.filtered().map((r: StockRow, i) => [
        String(i + 1),
        r.cropName,
        S.grade(r.grade),
        r.warehouseName,
        this.kg(r.availableGrams),
        this.kg(r.reservedGrams),
        this.kg(r.allocatedGrams),
        S.health(r.health),
        formatDateTime(r.lastUpdatedAt),
      ]),
    ];
    const url = URL.createObjectURL(new Blob([toCsv(lines)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = S.CSV_FILENAME;
    a.click();
    URL.revokeObjectURL(url);
  }

  isMain(id: unknown): boolean {
    return this.warehouses().some((w) => w.id === id && w.isMain);
  }

  tone(h: StockHealth): string {
    return HEALTH_TONE[h];
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NONE;
  }

  when(iso: unknown): string {
    return typeof iso === 'string' ? formatDateTime(iso) : S.NONE;
  }
}
