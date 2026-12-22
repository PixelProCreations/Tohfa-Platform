/**
 * Inventory shell → Ledger tab body (design 26 "Stock Ledger"): the "All Crop Stock Ledger" card
 * for the warehouse chosen in the shell's warehouse chip. Filters apply as they change (the design
 * has no Apply button); Clear Filter restores the opening state.
 *
 * DATA IS MOCK, served by StockTabsService. The ledger is append-only (BR-37); this screen only
 * reads it. Filtering is convenience only — scope is decided server-side (BR-30).
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Input,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { formatKg } from './inventory-dashboard.logic';
import {
  EMPTY_LEDGER_FILTER,
  MOVEMENT_TYPES,
  PAGE_SIZE_OPTIONS,
  filterLedgerRows,
  formatDateTime,
  formatDay,
  pageRange,
  pageRows,
  toLedgerRows,
  type LedgerFilter,
  type LedgerMovement,
  type LedgerRow,
  type MovementType,
} from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

const MOVEMENT_TONE: Readonly<Record<MovementType, string>> = {
  RECEIPT: 'ok',
  DISPATCH: 'err',
  ALLOCATION_ONLINE: 'amber',
  RESERVATION_HOLD: 'amber',
};

const MOVEMENT_ICON: Readonly<Record<MovementType, string>> = {
  RECEIPT: 'arrow_downward',
  DISPATCH: 'arrow_upward',
  ALLOCATION_ONLINE: 'call_split',
  RESERVATION_HOLD: 'lock',
};

@Component({
  selector: 'tohfa-stock-ledger-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      .card-title { color: var(--tohfa-ink); }
      .card-title .material-symbols-outlined { color: var(--tohfa-amber); }
      .filters {
        grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1.2fr) auto;
        margin-bottom: var(--space-12);
      }
      /* A bordered box holding the "Movement Type:" prefix and a borderless select. */
      .type-select {
        display: flex; align-items: center; gap: var(--space-4);
        min-height: var(--tohfa-min-touch-target); padding: 0 0 0 var(--space-12);
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border); border-radius: var(--tohfa-radius-input);
      }
      .type-select:focus-within { border-color: var(--tohfa-amber); box-shadow: var(--tohfa-focus-ring); }
      .type-select .prefix { flex: none; font-size: var(--fs-dense); font-weight: var(--fw-semi); white-space: nowrap; }
      .filters .type-select select {
        flex: 1; min-width: 0; min-height: auto; padding-left: 0;
        border: none; box-shadow: none; background: transparent;
        color: var(--tohfa-ink); font-weight: var(--fw-bold);
      }
      .range { position: relative; }
      .range-btn {
        width: 100%; display: flex; align-items: center; gap: var(--space-8);
        min-height: var(--tohfa-min-touch-target); padding: 0 var(--space-12);
        background: var(--tohfa-surface); color: var(--tohfa-ink);
        border: 1px solid var(--tohfa-border); border-radius: var(--tohfa-radius-input);
        font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-semi); cursor: pointer;
      }
      .range-btn .grow { flex: 1; text-align: left; }
      .range-btn .icon { color: var(--tohfa-slate); }
      .range-pop {
        position: absolute; z-index: 3; top: 100%; left: 0; right: 0; margin-top: var(--space-4);
        display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-10); padding: var(--space-12);
        background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-md);
        box-shadow: var(--shadow-card);
      }
      .range-pop label { display: flex; flex-direction: column; gap: var(--space-4); font-size: var(--fs-cap); font-weight: var(--fw-bold); }
      .refs { display: flex; flex-direction: column; font-size: var(--fs-cap); font-weight: var(--fw-bold); }
      .qty { min-width: var(--space-32); justify-content: center; }
      @media (max-width: 1200px) {
        .filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `,
  ],
  template: `
    <section class="card">
      <div class="card-head">
        <div class="grow">
          <h2 class="card-title"><span class="material-symbols-outlined" aria-hidden="true">stacks</span>{{ S.LEDGER_CARD_TITLE }}</h2>
          <p class="card-sub">{{ S.ledgerCardSubtitle(warehouseName) }}</p>
        </div>
      </div>

      <div class="filters" role="search">
        <div class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <label class="visually-hidden" for="lg-search">{{ S.SEARCH_LEDGER_LABEL }}</label>
          <input id="lg-search" type="search" class="tohfa-input" [placeholder]="S.SEARCH_LEDGER"
            [ngModel]="filter().query" (ngModelChange)="patch({ query: $event })" />
        </div>
        <div class="type-select">
          <span class="prefix" aria-hidden="true">{{ S.MOVEMENT_TYPE_PREFIX }}</span>
          <label class="visually-hidden" for="lg-type">{{ S.MOVEMENT_TYPE_LABEL }}</label>
          <select id="lg-type" class="tohfa-input" [ngModel]="filter().movementType" (ngModelChange)="setType($event)">
            <option value="">{{ S.ALL }}</option>
            <option *ngFor="let t of types" [value]="t">{{ S.movementOption(t) }}</option>
          </select>
        </div>
        <div class="range">
          <button type="button" class="range-btn" [attr.aria-label]="S.DATE_RANGE_LABEL" [attr.aria-expanded]="rangeOpen()" (click)="rangeOpen.set(!rangeOpen())">
            <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
            <span class="grow">{{ rangeLabel() }}</span>
            <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
          </button>
          <div class="range-pop" *ngIf="rangeOpen()">
            <label>{{ S.DATE_FROM }}
              <input type="date" class="tohfa-input" [max]="filter().to || null" [ngModel]="filter().from" (ngModelChange)="patch({ from: $event || '' })" />
            </label>
            <label>{{ S.DATE_TO }}
              <input type="date" class="tohfa-input" [min]="filter().from || null" [ngModel]="filter().to" (ngModelChange)="patch({ to: $event || '' })" />
            </label>
          </div>
        </div>
        <button type="button" class="tohfa-btn btn-outline" (click)="clear()">
          <span class="material-symbols-outlined icon" aria-hidden="true">restart_alt</span>{{ S.CLEAR_FILTER }}
        </button>
      </div>

      <tohfa-data-table
        [embedded]="true"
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
        [emptyMessage]="S.NO_MOVEMENTS"
        (pageChange)="page.set($event)"
      >
        <ng-template tohfaCell="sno" let-row><span class="strong">{{ row.sno }}</span></ng-template>
        <ng-template tohfaCell="cropName" let-row>
          <span class="product">
            <span class="thumb" role="img" [attr.aria-label]="S.PRODUCT_IMAGE">
              <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
            </span>
            <span class="product-name">{{ row.cropName }}</span>
          </span>
        </ng-template>
        <ng-template tohfaCell="grade" let-row><span class="muted">{{ S.grade(row.grade) }}</span></ng-template>
        <ng-template tohfaCell="movementType" let-row>
          <span class="pill" [ngClass]="movementTone(row.movementType)">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ movementIcon(row.movementType) }}</span>{{ row.movementType }}
          </span>
        </ng-template>
        <ng-template tohfaCell="refs" let-row>
          <span class="refs"><span *ngFor="let r of row.refs">{{ S.ref(r.kind, r.code) }}</span></span>
        </ng-template>
        <ng-template tohfaCell="occurredAt" let-row>
          <span class="when"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ when(row.occurredAt) }}</span>
        </ng-template>
        <ng-template tohfaCell="signedGrams" let-row>
          <span class="pill qty" [ngClass]="qtyTone(row)">{{ qty(row) }}</span>
        </ng-template>
        <ng-template tohfaCell="balanceGrams" let-row><span class="strong">{{ kg(row.balanceGrams) }}</span></ng-template>

        <button tohfaTableFooter type="button" class="tohfa-btn btn-outline" [disabled]="noEarlier()" (click)="loadEarlier()">
          <span class="material-symbols-outlined icon" aria-hidden="true">history</span>{{ noEarlier() ? S.NO_EARLIER : S.LOAD_EARLIER }}
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </button>
        <select tohfaTableFooterEnd class="per-page" [attr.aria-label]="S.PER_PAGE_LABEL" [ngModel]="pageSize()" (ngModelChange)="setPageSize($event)">
          <option *ngFor="let n of pageSizes" [ngValue]="n">{{ S.perPage(n) }}</option>
        </select>
      </tohfa-data-table>
    </section>
  `,
})
export class StockLedgerTabComponent implements OnInit {
  private readonly service = inject(StockTabsService);
  private readonly destroyRef = inject(DestroyRef);

  /** The warehouse chosen in the shell's chip select. */
  @Input() set warehouseId(id: string) {
    this.warehouse.set(id);
    this.page.set(1);
  }
  @Input() warehouseName = '';

  readonly S = S;
  readonly types = MOVEMENT_TYPES;
  readonly pageSizes = PAGE_SIZE_OPTIONS;

  /** What Clear Filter restores: no search, all types, the opening date range. */
  private opening: LedgerFilter = { ...EMPTY_LEDGER_FILTER };

  readonly warehouse = signal('');
  readonly movements = signal<readonly LedgerMovement[]>([]);
  readonly filter = signal<LedgerFilter>({ ...EMPTY_LEDGER_FILTER });
  readonly page = signal(1);
  readonly pageSize = signal(PAGE_SIZE_OPTIONS[0] ?? 10);
  readonly rangeOpen = signal(false);
  readonly noEarlier = signal(false);

  readonly rows = computed(() => toLedgerRows(this.movements()));
  readonly filtered = computed(() => filterLedgerRows(this.rows(), this.warehouse(), this.filter()));
  readonly tableRows = computed<Row[]>(() => {
    const first = pageRange(this.page(), this.pageSize(), this.filtered().length).first;
    return pageRows(this.filtered(), this.page(), this.pageSize()).map((r, i) => ({ ...r, sno: first + i }));
  });
  readonly footer = computed(() => {
    const total = this.filtered().length;
    const { first, last } = pageRange(this.page(), this.pageSize(), total);
    return S.showingMovements(first, last, total);
  });
  readonly rangeLabel = computed(() => {
    const { from, to } = this.filter();
    if (from !== '' && to !== '') return S.dateRange(formatDay(from), formatDay(to));
    if (from !== '') return S.dateFromOnly(formatDay(from));
    if (to !== '') return S.dateToOnly(formatDay(to));
    return S.ALL_DATES;
  });

  readonly columns: readonly Column[] = [
    { key: 'sno', header: S.COL_SNO },
    { key: 'cropName', header: S.COL_CROP_PRODUCT },
    { key: 'grade', header: S.COL_GRADE },
    { key: 'movementType', header: S.COL_MOVEMENT_TYPE },
    { key: 'refs', header: S.COL_REFERENCE },
    { key: 'occurredAt', header: S.COL_DATE_TIME },
    { key: 'signedGrams', header: S.COL_QUANTITY },
    { key: 'balanceGrams', header: S.COL_RUNNING_BALANCE },
  ];

  ngOnInit(): void {
    forkJoin({ movements: this.service.listLedger(), range: this.service.getLedgerDefaultRange() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((d) => {
        this.opening = { ...EMPTY_LEDGER_FILTER, ...d.range };
        this.filter.set({ ...this.opening });
        this.movements.set(d.movements);
      });
  }

  patch(p: Partial<Omit<LedgerFilter, 'movementType'>>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.page.set(1);
  }

  setType(value: string): void {
    const movementType = MOVEMENT_TYPES.find((t) => t === value) ?? '';
    this.filter.update((f) => ({ ...f, movementType }));
    this.page.set(1);
  }

  clear(): void {
    this.filter.set({ ...this.opening });
    this.rangeOpen.set(false);
    this.page.set(1);
  }

  setPageSize(n: number): void {
    this.pageSize.set(n);
    this.page.set(1);
  }

  loadEarlier(): void {
    this.service
      .listEarlierLedger()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((earlier) => {
        if (earlier.length === 0) this.noEarlier.set(true);
        else this.movements.update((m) => [...m, ...earlier]);
      });
  }

  movementTone(t: MovementType): string {
    return MOVEMENT_TONE[t];
  }

  movementIcon(t: MovementType): string {
    return MOVEMENT_ICON[t];
  }

  qtyTone(row: LedgerRow): string {
    if (row.direction === 'IN') return 'ok';
    if (row.direction === 'OUT') return 'err';
    return 'amber';
  }

  qty(row: LedgerRow): string {
    const abs = formatKg(Math.abs(row.signedGrams));
    if (row.direction === 'IN') return S.signedKg(abs, 'plus');
    if (row.direction === 'OUT') return S.signedKg(abs, 'minus');
    return S.signedKg(abs, 'none');
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NONE;
  }

  when(iso: unknown): string {
    return typeof iso === 'string' ? formatDateTime(iso) : S.NONE;
  }
}
