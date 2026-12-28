/**
 * Inventory shell → Ledger tab body (design 26 "Stock Ledger"): `GET /admin/stock-ledger`, newest
 * first, for the warehouse chosen in the shell's chip (or all of them). Movement type, dates, the
 * warehouse and `batchId` are filtered by the server; the search box and grade narrow the rows
 * already loaded, because the API has no such parameters. A row opens the movement detail.
 *
 * The ledger is append-only (BR-37); this screen only reads it. A row carries a batch uuid, so crop,
 * grade and batch code are named from `GET /admin/batches` and stay a dash for a role that cannot
 * read batches. Scope is decided server-side (BR-30).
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
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import { errorMessage } from '../customers/customers.logic';
import { StockMovementDetailComponent } from './stock-movement-detail.component';
import { kgText, signedKgText } from './stock-tabs.format';
import {
  EMPTY_LEDGER_FILTER,
  MOVEMENT_TYPES,
  PAGE_SIZE_OPTIONS,
  STOCK_GRADES,
  filterLedgerRows,
  formatDateTime,
  formatDay,
  pageRange,
  pageRows,
  toLedgerRow,
  type BatchDto,
  type LedgerEntryDto,
  type LedgerFilter,
  type LedgerRow,
  type MovementDirection,
  type StockWarehouse,
} from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';

const DIRECTION_TONE: Readonly<Record<MovementDirection, string>> = { IN: 'ok', OUT: 'err', NONE: 'amber' };
const DIRECTION_ICON: Readonly<Record<MovementDirection, string>> = {
  IN: 'arrow_downward',
  OUT: 'arrow_upward',
  NONE: 'call_split',
};

/** Rows per request; the server allows up to 100. */
const LEDGER_PAGE_LIMIT = 50;

@Component({
  selector: 'tohfa-stock-ledger-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, DataTableComponent, DataTableCellDirective, StockMovementDetailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      .card-title { color: var(--tohfa-ink); }
      .card-title .material-symbols-outlined { color: var(--tohfa-amber); }
      .filters {
        grid-template-columns: minmax(0, 1.4fr) minmax(0, 0.7fr) minmax(0, 1fr) minmax(0, 1.2fr) auto;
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
      .tohfa-banner { margin-bottom: var(--space-12); }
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
          <p class="card-sub">{{ S.ledgerCardSubtitle(warehouseLabel()) }}</p>
        </div>
      </div>

      <div class="filters" role="search">
        <div class="search">
          <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
          <label class="visually-hidden" for="lg-search">{{ S.SEARCH_LEDGER_LABEL }}</label>
          <input id="lg-search" type="search" class="tohfa-input" [placeholder]="S.SEARCH_LEDGER"
            [ngModel]="filter().query" (ngModelChange)="narrow({ query: $event })" />
        </div>
        <label class="visually-hidden" for="lg-grade">{{ S.COL_GRADE }}</label>
        <select id="lg-grade" class="tohfa-input" [ngModel]="filter().grade" (ngModelChange)="narrow({ grade: $event })">
          <option value="">{{ S.ALL_GRADES }}</option>
          <option *ngFor="let g of grades" [value]="g">{{ S.grade(g) }}</option>
        </select>
        <div class="type-select">
          <span class="prefix" aria-hidden="true">{{ S.MOVEMENT_TYPE_PREFIX }}</span>
          <label class="visually-hidden" for="lg-type">{{ S.MOVEMENT_TYPE_LABEL }}</label>
          <select id="lg-type" class="tohfa-input" [ngModel]="filter().movementType" (ngModelChange)="setType($event)">
            <option value="">{{ S.ALL }}</option>
            <option *ngFor="let t of types" [value]="t">{{ S.movement(t) }}</option>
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
              <input type="date" class="tohfa-input" [max]="filter().to || null" [ngModel]="filter().from" (ngModelChange)="refetch({ from: $event || '' })" />
            </label>
            <label>{{ S.DATE_TO }}
              <input type="date" class="tohfa-input" [min]="filter().from || null" [ngModel]="filter().to" (ngModelChange)="refetch({ to: $event || '' })" />
            </label>
          </div>
        </div>
        <button type="button" class="tohfa-btn btn-outline" (click)="clear()">
          <span class="material-symbols-outlined icon" aria-hidden="true">restart_alt</span>{{ S.CLEAR_FILTER }}
        </button>
      </div>

      <div class="tohfa-banner tohfa-banner-info" *ngIf="batch()">
        <span class="grow">{{ S.ONE_BATCH }}</span>
        <button type="button" class="tohfa-btn btn-plain" (click)="clearBatch.emit()">{{ S.ALL_BATCHES }}</button>
      </div>
      <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="error() as message">
        <span class="grow">{{ message }}</span>
        <button type="button" class="tohfa-btn btn-plain" (click)="retry()">{{ S.RETRY }}</button>
      </div>
      <p class="state" role="status" *ngIf="loading() && entries().length === 0">{{ S.LOADING }}</p>

      <tohfa-data-table
        *ngIf="entries().length > 0 || (!loading() && error() === null)"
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
            <span class="product-name">{{ row.cropName ?? S.NONE }}</span>
          </span>
        </ng-template>
        <ng-template tohfaCell="grade" let-row><span class="muted">{{ S.grade(row.grade) }}</span></ng-template>
        <ng-template tohfaCell="batchCode" let-row><span class="strong">{{ row.batchCode ?? S.NONE }}</span></ng-template>
        <ng-template tohfaCell="warehouseId" let-row><span class="wh">{{ warehouseOf(row.warehouseId) }}</span></ng-template>
        <ng-template tohfaCell="txnType" let-row>
          <span class="pill" [ngClass]="tone(row.direction)">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ icon(row.direction) }}</span>{{ S.movement(row.txnType) }}
          </span>
        </ng-template>
        <ng-template tohfaCell="ref" let-row>{{ row.ref ? S.ref(row.ref) : S.NONE }}</ng-template>
        <ng-template tohfaCell="performedAt" let-row>
          <span class="when"><span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>{{ when(row.performedAt) }}</span>
        </ng-template>
        <ng-template tohfaCell="deltaGrams" let-row>
          <span class="pill qty" [ngClass]="tone(row.direction)">{{ signed(row.deltaGrams) }}</span>
        </ng-template>
        <ng-template tohfaCell="balanceGrams" let-row><span class="strong">{{ kg(row.balanceGrams) }}</span></ng-template>

        <ng-template tohfaCell="id" let-row>
          <button type="button" class="row-icon" [attr.aria-label]="S.OPEN_MOVEMENT" [attr.title]="S.OPEN_MOVEMENT" (click)="opened.set(asRow(row))">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </button>
        </ng-template>

        <button tohfaTableFooter type="button" class="tohfa-btn btn-outline" [disabled]="nextCursor() === null || loading()" (click)="loadEarlier()">
          <span class="material-symbols-outlined icon" aria-hidden="true">history</span>{{ loading() ? S.LOADING : nextCursor() === null ? S.NO_EARLIER : S.LOAD_EARLIER }}
          <span class="material-symbols-outlined icon" aria-hidden="true">expand_more</span>
        </button>
        <select tohfaTableFooterEnd class="per-page" [attr.aria-label]="S.PER_PAGE_LABEL" [ngModel]="pageSize()" (ngModelChange)="setPageSize($event)">
          <option *ngFor="let n of pageSizes" [ngValue]="n">{{ S.perPage(n) }}</option>
        </select>
      </tohfa-data-table>
    </section>

    <tohfa-stock-movement-detail *ngIf="opened() as m" [row]="m" [warehouseName]="warehouseOf(m.warehouseId)" (closed)="opened.set(null)"></tohfa-stock-movement-detail>
  `,
})
export class StockLedgerTabComponent implements OnInit {
  private readonly service = inject(StockTabsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  /** The warehouse chosen in the shell's chip select; empty means every warehouse in scope. */
  @Input() set warehouseId(id: string) {
    if (id === this.warehouse()) return;
    this.warehouse.set(id);
    this.reload();
  }
  /** `?batchId=`: one batch's movements only. */
  @Input() set batchId(id: string) {
    if (id === this.batch()) return;
    this.batch.set(id);
    this.reload();
  }
  @Input() set warehouses(list: readonly StockWarehouse[]) {
    this.warehouseNames.set(new Map(list.map((w) => [w.id, w.name])));
  }
  @Output() readonly clearBatch = new EventEmitter<void>();

  readonly S = S;
  readonly types = MOVEMENT_TYPES;
  readonly grades = STOCK_GRADES;
  readonly pageSizes = PAGE_SIZE_OPTIONS;
  readonly kg = kgText;
  readonly signed = signedKgText;
  readonly when = formatDateTime;

  readonly warehouse = signal('');
  readonly batch = signal('');
  private readonly warehouseNames = signal<ReadonlyMap<string, string>>(new Map());
  private readonly batches = signal<ReadonlyMap<string, BatchDto>>(new Map());
  readonly entries = signal<readonly LedgerEntryDto[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly filter = signal<LedgerFilter>({ ...EMPTY_LEDGER_FILTER });
  readonly page = signal(1);
  readonly pageSize = signal(PAGE_SIZE_OPTIONS[0] ?? 10);
  readonly rangeOpen = signal(false);
  readonly opened = signal<LedgerRow | null>(null);

  private started = false;
  private request: Subscription | null = null;

  readonly rows = computed(() => this.entries().map((e) => toLedgerRow(e, this.batches())));
  readonly filtered = computed(() => filterLedgerRows(this.rows(), this.filter()));
  readonly tableRows = computed<Row[]>(() => {
    const first = pageRange(this.page(), this.pageSize(), this.filtered().length).first;
    return pageRows(this.filtered(), this.page(), this.pageSize()).map((r, i) => ({ ...r, sno: first + i }));
  });
  readonly footer = computed(() => {
    const total = this.filtered().length;
    const { first, last } = pageRange(this.page(), this.pageSize(), total);
    return S.showingMovements(first, last, total);
  });
  readonly warehouseLabel = computed(() =>
    this.warehouse() === '' ? S.ALL_WAREHOUSES : (this.warehouseNames().get(this.warehouse()) ?? S.NONE),
  );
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
    { key: 'batchCode', header: S.COL_BATCH },
    { key: 'warehouseId', header: S.COL_WAREHOUSE },
    { key: 'txnType', header: S.COL_MOVEMENT_TYPE },
    { key: 'ref', header: S.COL_REFERENCE },
    { key: 'performedAt', header: S.COL_DATE_TIME },
    { key: 'deltaGrams', header: S.COL_QUANTITY },
    { key: 'balanceGrams', header: S.COL_BATCH_BALANCE },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.started = true;
    this.reload();
    if (this.rbac.can('inventory.batch.view')) {
      // Only names the rows, so a failure leaves dashes and never blocks the ledger.
      this.service
        .walkBatches()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({ next: (w) => this.batches.set(new Map(w.items.map((b) => [b.id, b]))), error: () => undefined });
    }
  }

  /** The first page again, for new server-side filters. */
  reload(): void {
    if (!this.started) return;
    this.entries.set([]);
    this.nextCursor.set(null);
    this.page.set(1);
    this.fetch(undefined);
  }

  loadEarlier(): void {
    const cursor = this.nextCursor();
    if (cursor !== null) this.fetch(cursor);
  }

  retry(): void {
    this.fetch(this.nextCursor() ?? undefined);
  }

  private fetch(cursor: string | undefined): void {
    // A newer filter replaces an unanswered request, so an old answer never lands on new filters.
    this.request?.unsubscribe();
    this.loading.set(true);
    this.error.set(null);
    this.request = this.service
      .listLedger(this.filter(), { warehouseId: this.warehouse(), batchId: this.batch(), cursor, limit: LEDGER_PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (p) => {
          this.entries.update((e) => [...e, ...p.items]);
          this.nextCursor.set(p.page.hasMore ? p.page.nextCursor : null);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  /** Search and grade: over the loaded rows, no request. */
  narrow(p: Partial<Pick<LedgerFilter, 'query' | 'grade'>>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.page.set(1);
  }

  refetch(p: Partial<Pick<LedgerFilter, 'from' | 'to' | 'movementType'>>): void {
    this.filter.update((f) => ({ ...f, ...p }));
    this.reload();
  }

  setType(value: string): void {
    this.refetch({ movementType: MOVEMENT_TYPES.find((t) => t === value) ?? '' });
  }

  clear(): void {
    this.filter.set({ ...EMPTY_LEDGER_FILTER });
    this.rangeOpen.set(false);
    this.reload();
  }

  setPageSize(n: number): void {
    this.pageSize.set(n);
    this.page.set(1);
  }

  warehouseOf(id: string): string {
    return this.warehouseNames().get(id) ?? S.NONE;
  }

  asRow(row: Row): LedgerRow {
    return row as unknown as LedgerRow;
  }

  tone(d: MovementDirection): string {
    return DIRECTION_TONE[d];
  }

  icon(d: MovementDirection): string {
    return DIRECTION_ICON[d];
  }
}
