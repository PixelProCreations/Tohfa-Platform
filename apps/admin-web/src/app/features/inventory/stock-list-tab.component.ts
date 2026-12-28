/**
 * Inventory shell → Stock tab body (design 25 "Stock List"): the LOW_STOCK alerts, the filter row
 * and the stock table. The KPI tiles, Export and Add Stock live in the shell header, above the tab
 * row: this tab emits its figures through `kpisChange`, and Export calls `exportCsv()` here so it
 * exports what the filters show.
 *
 * Figures are per warehouse + crop + grade over every ACTIVE batch (`GET /admin/batches`), as the
 * mobile app totals them; Allocated comes from `GET /admin/allocations` when the role may read it.
 * Filters are drafted in the controls and take effect on "Filter" (or Enter in the search box);
 * Reset clears both. Filtering is convenience only: scope is decided server-side (BR-30).
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, of } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { errorMessage } from '../customers/customers.logic';
import { StockLowStockPanelComponent } from './stock-low-stock-panel.component';
import { kgText } from './stock-tabs.format';
import {
  EMPTY_STOCK_FILTER,
  PAGE_SIZE_OPTIONS,
  STOCK_GRADES,
  aggregateStock,
  allocatedByGroup,
  cropNamesOf,
  filterStockRows,
  formatDay,
  pageRange,
  pageRows,
  stockKpis,
  toCsv,
  type AllocationDto,
  type BatchDto,
  type StockFilter,
  type StockHealth,
  type StockKpis,
  type StockRow,
  type StockWarehouse,
  type Walked,
} from './stock-tabs.logic';
import { ReadableWarehousesService } from './readable-warehouses.service';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

const HEALTHS: readonly StockHealth[] = ['HEALTHY', 'LOW', 'OUT'];
const HEALTH_TONE: Readonly<Record<StockHealth, string>> = { HEALTHY: 'ok', LOW: 'err', OUT: 'err' };

@Component({
  selector: 'tohfa-stock-list-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective, StockLowStockPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      :host { display: flex; flex-direction: column; gap: var(--space-16); }
      .filters {
        grid-template-columns: minmax(0, 1.6fr) repeat(4, minmax(0, 1fr)) auto auto;
      }
      @media (max-width: 1200px) {
        .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `,
  ],
  template: `
    <tohfa-stock-low-stock-panel *ngIf="canAlerts" [cropNames]="cropNames()" [warehouseNames]="warehouseNames()"></tohfa-stock-low-stock-panel>

    <form class="filters" role="search" [attr.aria-label]="S.FILTERS_REGION" (ngSubmit)="apply()">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="sl-search">{{ S.SEARCH_STOCK_LABEL }}</label>
        <input id="sl-search" name="query" type="search" class="tohfa-input" [placeholder]="S.SEARCH_STOCK"
          [ngModel]="draft().query" (ngModelChange)="patch({ query: $event })" />
      </div>
      <label class="visually-hidden" for="sl-wh">{{ S.COL_WAREHOUSE }}</label>
      <select id="sl-wh" name="warehouseId" class="tohfa-input" [ngModel]="draft().warehouseId" (ngModelChange)="patch({ warehouseId: $event })">
        <option *ngIf="selection.showAll" value="">{{ S.ALL_WAREHOUSES }}</option>
        <option *ngFor="let w of warehouseList()" [value]="w.id">{{ w.name }}</option>
      </select>
      <label class="visually-hidden" for="sl-grade">{{ S.COL_GRADE }}</label>
      <select id="sl-grade" name="grade" class="tohfa-input" [ngModel]="draft().grade" (ngModelChange)="patch({ grade: $event })">
        <option value="">{{ S.ALL_GRADES }}</option>
        <option *ngFor="let g of grades" [value]="g">{{ S.grade(g) }}</option>
      </select>
      <label class="visually-hidden" for="sl-loc">{{ S.STORAGE_LOCATION }}</label>
      <select id="sl-loc" name="storageLocation" class="tohfa-input" [ngModel]="draft().storageLocation" (ngModelChange)="patch({ storageLocation: $event })">
        <option value="">{{ S.ALL_LOCATIONS }}</option>
        <option *ngFor="let l of locations()" [value]="l">{{ l }}</option>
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

    <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="error() as message">
      <span class="grow">{{ message }}</span>
      <button type="button" class="tohfa-btn btn-plain" (click)="load()">{{ S.RETRY }}</button>
    </div>
    <p class="tohfa-banner tohfa-banner-warning" role="status" *ngIf="partial()">{{ S.PARTIAL_TOTALS }}</p>
    <p class="tohfa-banner tohfa-banner-warning" role="status" *ngIf="loaded() && threshold() === null">{{ S.NO_THRESHOLD }}</p>
    <section class="card state" role="status" *ngIf="loading()">{{ S.LOADING }}</section>

    <tohfa-data-table
      *ngIf="loaded()"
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
            {{ S.crop(row.cropName) }}
          </a>
        </span>
      </ng-template>
      <ng-template tohfaCell="grade" let-row><span class="muted">{{ S.grade(row.grade) }}</span></ng-template>
      <ng-template tohfaCell="warehouseName" let-row>
        <span class="wh" [class.main]="isMain(row.warehouseId)">{{ row.warehouseName ?? S.NONE }}</span>
      </ng-template>
      <ng-template tohfaCell="availableGrams" let-row><span class="strong">{{ kg(row.availableGrams) }}</span></ng-template>
      <ng-template tohfaCell="reservedGrams" let-row><span class="strong">{{ kg(row.reservedGrams) }}</span></ng-template>
      <ng-template tohfaCell="allocatedGrams" let-row><span class="strong">{{ kg(row.allocatedGrams) }}</span></ng-template>
      <ng-template tohfaCell="health" let-row>
        <span class="pill" [ngClass]="tone(row.health)">{{ S.health(row.health) }}</span>
      </ng-template>
      <ng-template tohfaCell="lastReceivedOn" let-row><span class="muted">{{ day(row.lastReceivedOn) }}</span></ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="actions">
          <a class="row-icon" [routerLink]="['/inventory/crops', row.cropId]" [queryParams]="{ grade: row.grade, warehouseId: row.warehouseId }"
            [attr.aria-label]="S.VIEW" [attr.title]="S.VIEW">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </a>
          <a *ngIf="canCount" class="row-icon edit" routerLink="/inventory/stock/count" [queryParams]="countQuery(row)" [attr.aria-label]="S.ADJUST" [attr.title]="S.ADJUST">
            <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>
          </a>
          <button type="button" class="row-icon" [attr.aria-label]="S.MORE" [attr.aria-expanded]="openMenu() === row.id" (click)="toggleMenu(row.id)">
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <span class="menu" *ngIf="openMenu() === row.id" role="menu">
            <a *ngIf="canLedger" role="menuitem" routerLink="/inventory/stock" [queryParams]="ledgerQuery(row)">{{ S.VIEW_LEDGER }}</a>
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

  @Input() set warehouses(list: readonly StockWarehouse[]) {
    this.warehouseList.set(list);
  }
  /** A warehouse to open the filter on (from `?warehouseId=`); '' leaves the filter alone. */
  @Input() set warehouseId(id: string) {
    if (id === '') return;
    this.draft.update((d) => ({ ...d, warehouseId: id }));
    this.applied.update((d) => ({ ...d, warehouseId: id }));
    this.page.set(1);
  }
  /** Null while the figures are not known. */
  @Output() readonly kpisChange = new EventEmitter<StockKpis | null>();

  readonly S = S;
  readonly healths = HEALTHS;
  readonly grades = STOCK_GRADES;
  readonly pageSizes = PAGE_SIZE_OPTIONS;
  readonly kg = kgText;

  // UI gating only; the API re-checks every call with requirePermission.
  readonly canCount = this.rbac.can('inventory.stock_verification.perform');
  readonly canLedger = this.rbac.can('inventory.stock_ledger.view_own') || this.rbac.can('inventory.stock_ledger.view_all');
  readonly canAlerts = this.rbac.can('alert.own.view');
  private readonly canAllocations = this.rbac.can('allocation.dashboard.view');

  readonly warehouseList = signal<readonly StockWarehouse[]>([]);
  readonly warehouseNames = computed(() => new Map(this.warehouseList().map((w) => [w.id, w.name])));

  readonly loading = signal(true);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);
  private readonly batches = signal<Walked<BatchDto>>({ items: [], complete: true });
  /** Null when the role may not read allocations or they failed: the column is then a dash, not 0. */
  private readonly allocations = signal<Walked<AllocationDto> | null>(null);
  readonly threshold = signal<string | null>(null);

  /** A Sub Warehouse Admin opens on, and resets to, its own warehouse. */
  readonly selection = inject(ReadableWarehousesService).selection();
  private readonly emptyFilter: Readonly<StockFilter> = { ...EMPTY_STOCK_FILTER, warehouseId: this.selection.initialId };
  readonly draft = signal<StockFilter>({ ...this.emptyFilter });
  readonly applied = signal<StockFilter>({ ...this.emptyFilter });
  readonly page = signal(1);
  readonly pageSize = signal(PAGE_SIZE_OPTIONS[0] ?? 10);
  readonly openMenu = signal<string | null>(null);

  readonly cropNames = computed(() => cropNamesOf(this.batches().items));
  readonly rows = computed(() => {
    const allocations = this.allocations();
    return aggregateStock(this.batches().items, {
      warehouseNames: this.warehouseNames(),
      lowThresholdKg: this.threshold(),
      allocated: allocations === null ? null : allocatedByGroup(allocations.items),
    });
  });
  readonly locations = computed(() => [...new Set(this.rows().flatMap((r) => r.storageLocations))].sort((a, b) => a.localeCompare(b)));
  readonly partial = computed(
    () => !this.batches().complete || this.allocations()?.complete === false || this.rows().some((r) => !r.complete),
  );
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
    { key: 'lastReceivedOn', header: S.COL_LAST_RECEIVED },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    forkJoin({
      batches: this.service.walkBatches({ status: 'ACTIVE' }),
      threshold: this.service.getLowStockThresholdKg(),
      allocations: this.canAllocations ? this.service.walkAllocations().pipe(catchError(() => of(null))) : of(null),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          this.batches.set(d.batches);
          this.threshold.set(d.threshold);
          this.allocations.set(d.allocations);
          this.loading.set(false);
          this.loaded.set(true);
          this.kpisChange.emit(stockKpis(this.rows()));
        },
        error: (err: unknown) => {
          this.loading.set(false);
          this.error.set(errorMessage(err));
        },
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
    this.draft.set({ ...this.emptyFilter });
    this.applied.set({ ...this.emptyFilter });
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
      [S.COL_SNO, S.COL_PRODUCT_CROP, S.COL_GRADE, S.COL_WAREHOUSE, S.COL_AVAILABLE, S.COL_RESERVED, S.COL_ALLOCATED, S.COL_STOCK_STATUS, S.COL_LAST_RECEIVED],
      ...this.filtered().map((r: StockRow, i) => [
        String(i + 1),
        S.crop(r.cropName),
        S.grade(r.grade),
        r.warehouseName ?? S.NONE,
        this.kg(r.availableGrams),
        this.kg(r.reservedGrams),
        this.kg(r.allocatedGrams),
        S.health(r.health),
        this.day(r.lastReceivedOn),
      ]),
    ];
    const url = URL.createObjectURL(new Blob([toCsv(lines)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = S.CSV_FILENAME;
    a.click();
    URL.revokeObjectURL(url);
  }

  /** The API filters the ledger by batch only, so a product with several batches opens the full ledger. */
  ledgerQuery(row: Row): Record<string, string> {
    const only = this.onlyBatchId(row);
    return only === null ? { tab: 'ledger' } : { tab: 'ledger', batchId: only };
  }

  /** A count is of one batch: name it when there is only one, else let the count screen offer them. */
  countQuery(row: Row): Record<string, string> {
    const only = this.onlyBatchId(row);
    if (only !== null) return { batchId: only };
    const { warehouseId, cropId, grade } = row as unknown as StockRow;
    return { warehouseId, cropId, grade };
  }

  private onlyBatchId(row: Row): string | null {
    const { batches } = row as unknown as StockRow;
    return batches.length === 1 ? (batches[0]?.id ?? null) : null;
  }

  isMain(id: unknown): boolean {
    return this.warehouseList().some((w) => w.id === id && w.isMain);
  }

  tone(h: StockHealth): string {
    return HEALTH_TONE[h];
  }

  day(ymd: unknown): string {
    return typeof ymd === 'string' ? formatDay(ymd) : S.NONE;
  }
}
