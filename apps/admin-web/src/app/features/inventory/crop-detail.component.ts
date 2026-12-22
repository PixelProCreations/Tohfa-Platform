/**
 * Inventory & Warehouse → crop detail (design "Tomato" crop detail), reached from a Stock Items row
 * or a Stock Alert on the dashboard: `/inventory/crops/:cropId?grade=&warehouseId=`.
 *
 * Every figure is read from docs/openapi.yaml endpoints inside the caller's warehouse scope
 * (BR-30; filtering here is convenience only):
 * - Stock, Stock Overview, Stock by Warehouse: `GET /admin/batches?cropId=&grade=`
 *   (`inventory.batch.view`), ACTIVE batches summed per warehouse in integer grams; statuses use the
 *   `GET /admin/inventory/overview` thresholds (BR-77e / BR-165; "Not configured" per BR-116c).
 * - Crop Information: `GET /admin/crop-master` (`admin.crop_taxonomy.manage`) for the code,
 *   category, description and author; the category name from `GET /catalog/categories`.
 * - Stock Movement History: `GET /admin/stock-ledger?batchId=&from=`
 *   (`inventory.stock_ledger.view_own`), one call per batch, merged newest first.
 *
 * SPEC GAPS (shown honestly, not mocked):
 * - The stock ledger has no `cropId` filter, so history is read per batch for the
 *   HISTORY_BATCH_LIMIT most recently received batches and says so when it is partial.
 * - `StockLedgerEntry` has no human-readable reference number (design: `ADJ-00125`); the Reference
 *   column shows a type prefix + the first characters of `refId`.
 * - The design's "Issue" and "Opening Stock" movement types are not `StockTxnType` values; the
 *   real types are labelled instead.
 * - No `GET /admin/crop-master/{id}`; the list is read and filtered. Roles without
 *   `admin.crop_taxonomy.manage` see "—" for the taxonomy fields.
 * - No crop image URL exists on `Batch` or `CropMaster`, so the header shows a placeholder.
 * - Edit Crop opens the crop taxonomy editor (Produce & Crop → Crop Data → Crop Types).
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
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import {
  historyBatches,
  latestReceivedOn,
  movementTone,
  normalizeMovements,
  overallStatus,
  periodStart,
  referenceLabel,
  signedKg,
  stockByWarehouse,
  type Movement,
  type MovementTone,
  type Period,
} from './crop-detail.logic';
import { CROP_DETAIL_STRINGS as S } from './crop-detail.strings';
import {
  formatKg,
  paginate,
  parseKgToGrams,
  type StockStatus,
  type StockThresholds,
} from './inventory-dashboard.logic';
import {
  AdminInventoryService,
  type BatchSummary,
  type CropMasterRow,
  type InventoryOverview,
  type LedgerRow,
} from './inventory.service';

/** Rows per page of the movement history (the design shows five). */
const PAGE_SIZE = 5;
/** `GET /admin/batches` maximum page size (LimitParam). */
const BATCH_PAGE_LIMIT = 100;
/** How many batches' ledgers are read for the history (no crop filter on the ledger). */
const HISTORY_BATCH_LIMIT = 10;
/** Ledger rows read per batch (LimitParam maximum). */
const LEDGER_PAGE_LIMIT = 100;

const STATUS_BADGE: Readonly<Record<StockStatus, string>> = {
  LOW_STOCK: 'tohfa-badge-danger',
  REORDER_SOON: 'tohfa-badge-warning',
  IN_STOCK: 'tohfa-badge-success',
  NOT_CONFIGURED: 'tohfa-badge-neutral',
};

const TONE_BADGE: Readonly<Record<MovementTone, string>> = {
  success: 'tohfa-badge-success',
  warning: 'tohfa-badge-warning',
  info: 'tohfa-badge-info',
  danger: 'tohfa-badge-danger',
  neutral: 'tohfa-badge-neutral',
  purple: 'tohfa-badge-purple',
};

interface InfoRow {
  label: string;
  value: string;
  /** Rendered as the inventory status badge instead of text. */
  badge?: boolean;
}

@Component({
  selector: 'tohfa-crop-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Header ---------- */
      .page-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .title-block {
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
        border: var(--border-card);
        border-radius: 10px;
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        text-decoration: none;
        flex: none;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .photo {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border: var(--border-card);
        border-radius: var(--r-sm);
        background: var(--tohfa-page);
        color: var(--tohfa-muted);
      }
      .photo .icon {
        font-size: var(--icon-dialog-close);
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
      .head-actions {
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }
      .head-actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .kebab {
        padding: 0 var(--space-12);
      }
      .menu {
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 10;
        display: flex;
        flex-direction: column;
        min-width: max-content;
        margin: var(--space-4) 0 0;
        padding: var(--space-4);
        list-style: none;
        border: var(--border-card);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
        box-shadow: var(--shadow-dialog);
      }
      .menu a {
        display: block;
        padding: var(--space-8) var(--space-12);
        border-radius: var(--r-sm);
        color: var(--tohfa-ink);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        text-decoration: none;
      }
      .menu a:hover {
        background: var(--tohfa-page);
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
        gap: var(--space-10);
        min-width: 0;
      }
      .tohfa-kpi-chip {
        flex: none;
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .tohfa-kpi-chip .icon {
        font-size: var(--icon-kpi-chip);
      }
      .kpi-label {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .kpi-value {
        display: block;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        line-height: 1.3;
      }

      /* ---------- Cards ---------- */
      .grid {
        display: grid;
        grid-template-columns: var(--layout-dashboard-row);
        gap: var(--space-14);
        align-items: start;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        margin-bottom: var(--space-12);
      }
      .card-title {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .info {
        margin: 0;
      }
      .info-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-10) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-cell);
      }
      .info-row:last-child {
        border-bottom: none;
      }
      .info-row dt {
        color: var(--tohfa-slate);
        font-weight: var(--fw-medium);
      }
      .info-row dd {
        margin: 0;
        font-weight: var(--fw-bold);
        text-align: right;
      }
      .note {
        margin: var(--space-8) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }

      /* Stock overview */
      .total {
        margin: 0;
        font-size: var(--fs-kpi);
        font-weight: var(--fw-xbold);
        line-height: 1;
      }
      .total-label {
        margin: var(--space-6) 0 var(--space-12);
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .bar {
        display: flex;
        gap: var(--space-4);
        height: var(--space-6);
        margin-bottom: var(--space-12);
        overflow: hidden;
        border-radius: var(--r-pill);
        background: var(--tohfa-divider);
      }
      .bar span {
        background: var(--ok);
      }
      .wh-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .wh-line {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        font-size: var(--fs-cell);
      }
      .wh-name {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        color: var(--tohfa-brown);
        font-weight: var(--fw-bold);
      }
      .wh-name .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-amber);
      }
      .stock {
        font-weight: var(--fw-xbold);
      }
      .empty-note {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* Movement history */
      .period {
        position: relative;
        display: flex;
        align-items: center;
      }
      .period .icon {
        position: absolute;
        left: var(--space-10);
        color: var(--tohfa-slate);
        pointer-events: none;
      }
      .period .tohfa-input {
        width: auto;
        min-height: var(--tohfa-min-touch-target);
        padding-left: var(--space-32);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .brown {
        color: var(--tohfa-brown);
        font-weight: var(--fw-semi);
      }
      .qty-in {
        color: var(--ok);
        font-weight: var(--fw-bold);
      }
      .qty-out {
        color: var(--err);
        font-weight: var(--fw-bold);
      }
      .by {
        color: var(--info);
        font-weight: var(--fw-semi);
      }
      .strong {
        font-weight: var(--fw-semi);
      }

      /* Related information */
      .related {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .related li {
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }

      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .grid,
        .related {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="title-block">
        <a routerLink="/inventory" class="back-tile" [attr.aria-label]="S.BACK" [title]="S.BACK">
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <span class="photo" role="img" [attr.aria-label]="S.CROP_IMAGE">
          <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
        </span>
        <h1 class="page-title">{{ cropName() }}</h1>
      </div>
      <div class="head-actions">
        <a *ngIf="canEditCrop" routerLink="/listings" [queryParams]="editCropQuery()" class="tohfa-btn tohfa-btn-primary">
          <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.EDIT_CROP }}
        </a>
        <button
          type="button"
          class="tohfa-btn tohfa-btn-secondary kebab"
          [attr.aria-label]="S.MORE_ACTIONS"
          aria-haspopup="menu"
          [attr.aria-expanded]="menuOpen()"
          (click)="menuOpen.set(!menuOpen())"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
        </button>
        <ul class="menu" role="menu" *ngIf="menuOpen()">
          <li role="none" *ngIf="latestBatchId() as id">
            <a role="menuitem" [routerLink]="['/inventory/batches', id]">{{ S.MENU_LATEST_BATCH }}</a>
          </li>
          <li role="none" *ngIf="canViewLedger">
            <a role="menuitem" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger' }">{{ S.MENU_STOCK_LEDGER }}</a>
          </li>
        </ul>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-info" *ngIf="!canViewBatches" role="status">{{ S.NO_ACCESS }}</p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.LOAD_ERROR }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi">
        <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">inventory_2</span></span>
        <span><span class="kpi-label">{{ S.KPI_TOTAL_STOCK }}</span><span class="kpi-value">{{ totalText() }}</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">sell</span></span>
        <span><span class="kpi-label">{{ S.KPI_CATEGORY }}</span><span class="kpi-value">{{ categoryName() }}</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">star</span></span>
        <span><span class="kpi-label">{{ S.KPI_GRADE }}</span><span class="kpi-value">{{ gradeText }}</span></span>
      </li>
      <li class="tohfa-kpi-card kpi">
        <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">stacks</span></span>
        <span>
          <span class="kpi-label">{{ S.KPI_STATUS }}</span>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(status())">{{ S.STATUS[status()] }}</span>
        </span>
      </li>
    </ul>

    <div class="grid">
      <section class="tohfa-card" aria-labelledby="crop-info-title">
        <div class="card-head">
          <h2 class="card-title" id="crop-info-title">{{ S.INFO_TITLE }}</h2>
        </div>
        <dl class="info">
          <div class="info-row" *ngFor="let r of infoRows()">
            <dt>{{ r.label }}</dt>
            <dd>
              <span *ngIf="r.badge; else text" class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(status())">{{ r.value }}</span>
              <ng-template #text>{{ r.value }}</ng-template>
            </dd>
          </div>
        </dl>
        <p class="note" *ngIf="!canEditCrop">{{ S.TAXONOMY_GAP }}</p>
      </section>

      <div class="stack">
        <section class="tohfa-card" aria-labelledby="crop-overview-title">
          <div class="card-head">
            <h2 class="card-title" id="crop-overview-title">{{ S.OVERVIEW_TITLE }}</h2>
          </div>
          <p class="total">{{ totalText() }}</p>
          <p class="total-label">{{ S.OVERVIEW_TOTAL }}</p>
          <ng-container *ngIf="warehouses().length > 0; else noStock">
            <div class="bar" aria-hidden="true">
              <span *ngFor="let w of warehouses()" [style.flex-grow]="w.sharePercent"></span>
            </div>
            <ul class="wh-list">
              <li class="wh-line" *ngFor="let w of warehouses()">
                <span class="wh-name"><span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span>{{ w.warehouseName }}</span>
                <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(w.status)">{{ S.STATUS[w.status] }}</span>
              </li>
            </ul>
          </ng-container>
          <ng-template #noStock><p class="empty-note">{{ S.NO_STOCK }}</p></ng-template>
        </section>

        <section class="tohfa-card" aria-labelledby="crop-by-wh-title">
          <div class="card-head">
            <h2 class="card-title" id="crop-by-wh-title">{{ S.BY_WAREHOUSE_TITLE }}</h2>
          </div>
          <tohfa-data-table [embedded]="true" [columns]="warehouseColumns" [rows]="warehouseRows()" [emptyMessage]="S.NO_STOCK">
            <ng-template tohfaCell="warehouseName" let-row>
              <span class="wh-name"><span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span>{{ row.warehouseName }}</span>
            </ng-template>
            <ng-template tohfaCell="stockGrams" let-row><span class="stock">{{ kgText(row.stockGrams) }}</span></ng-template>
          </tohfa-data-table>
        </section>
      </div>
    </div>

    <section class="tohfa-card" aria-labelledby="crop-history-title">
      <div class="card-head">
        <h2 class="card-title" id="crop-history-title">{{ S.HISTORY_TITLE }}</h2>
        <div class="period">
          <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
          <label class="visually-hidden" for="crop-period">{{ S.PERIOD_LABEL }}</label>
          <select id="crop-period" class="tohfa-input" [ngModel]="period()" (ngModelChange)="setPeriod($event)" [disabled]="!canViewLedger">
            <option *ngFor="let p of S.PERIODS" [value]="p.value">{{ p.label }}</option>
          </select>
        </div>
      </div>
      <tohfa-data-table
        [embedded]="true"
        [columns]="historyColumns"
        [rows]="historyRows()"
        [total]="movements().length"
        [page]="page()"
        [pageSize]="pageSize"
        [iconPager]="true"
        [alwaysShowPager]="true"
        [footerLabel]="historyFooter()"
        [prevLabel]="S.PREV_PAGE"
        [nextLabel]="S.NEXT_PAGE"
        [emptyMessage]="!canViewLedger ? S.HISTORY_NO_ACCESS : historyLoading() ? S.HISTORY_LOADING : S.HISTORY_EMPTY"
        (pageChange)="page.set($event)"
      >
        <ng-template tohfaCell="at" let-row><span class="strong">{{ dateTimeText(row.at) }}</span></ng-template>
        <ng-template tohfaCell="type" let-row>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="toneBadge(row.type)">{{ S.movement(asText(row.type)) }}</span>
        </ng-template>
        <ng-template tohfaCell="warehouseName" let-row><span class="brown">{{ row.warehouseName }}</span></ng-template>
        <ng-template tohfaCell="deltaGrams" let-row>
          <span [class.qty-in]="isInflow(row)" [class.qty-out]="!isInflow(row)">{{ deltaText(row) }}</span>
        </ng-template>
        <ng-template tohfaCell="by" let-row><span class="by">{{ row.by ?? S.NOT_AVAILABLE }}</span></ng-template>
      </tohfa-data-table>
      <p class="note" *ngIf="historyPartial()">{{ S.historyPartial(historyBatchLimit) }}</p>
    </section>

    <section class="tohfa-card" aria-labelledby="crop-related-title">
      <div class="card-head">
        <h2 class="card-title" id="crop-related-title">{{ S.RELATED_TITLE }}</h2>
      </div>
      <ul class="related">
        <li>
          <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">warehouse</span></span>
          <span><span class="kpi-label">{{ S.RELATED_WAREHOUSE }}</span><span class="kpi-value">{{ linkedWarehouse() }}</span></span>
        </li>
        <li>
          <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">sell</span></span>
          <span><span class="kpi-label">{{ S.RELATED_CATEGORY }}</span><span class="kpi-value">{{ categoryName() }}</span></span>
        </li>
        <li>
          <span class="tohfa-kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">stacks</span></span>
          <span>
            <span class="kpi-label">{{ S.RELATED_STATUS }}</span>
            <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(status())">{{ S.STATUS[status()] }}</span>
          </span>
        </li>
      </ul>
    </section>
  `,
})
export class CropDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly inventory = inject(AdminInventoryService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly historyBatchLimit = HISTORY_BATCH_LIMIT;
  /** Crop Types editor in Produce & Crop → Edit Crop. */
  readonly editQuery = { view: 'edit_crop' };
  readonly editCropQuery = computed(() => ({
    view: 'edit_crop',
    cropId: this.crop()?.code ?? this.cropId,
  }));

  // UI gating only; every call is re-checked by the API's requirePermission.
  readonly canViewBatches = this.rbac.can('inventory.batch.view');
  readonly canViewLedger = this.rbac.can('inventory.stock_ledger.view_own');
  /** The crop taxonomy is readable and editable only with this code. */
  readonly canEditCrop = this.rbac.can('admin.crop_taxonomy.manage');

  private readonly cropId = this.route.snapshot.paramMap.get('cropId') ?? '';
  private readonly grade = this.route.snapshot.queryParamMap.get('grade') ?? '';
  private readonly focusWarehouseId = this.route.snapshot.queryParamMap.get('warehouseId') ?? '';
  readonly gradeText = this.grade === '' ? S.ALL_GRADES : S.grade(this.grade);

  readonly overview = signal<InventoryOverview | null>(null);
  readonly batches = signal<BatchSummary[]>([]);
  readonly crop = signal<CropMasterRow | null>(null);
  readonly categoryLabel = signal<string | null>(null);
  readonly ledger = signal<LedgerRow[]>([]);
  readonly historyLoading = signal(false);
  readonly loadError = signal(false);
  readonly menuOpen = signal(false);
  readonly period = signal<Period>('ALL');
  readonly page = signal(1);

  private readonly names = computed(
    () => new Map((this.overview()?.warehouses ?? []).map((w) => [w.warehouseId, w.name])),
  );
  private readonly thresholds = computed<StockThresholds>(() => {
    const t = this.overview()?.thresholds;
    return {
      lowGrams: parseKgToGrams(t?.lowStockThresholdKg),
      criticalGrams: parseKgToGrams(t?.criticalStockThresholdKg),
    };
  });

  readonly warehouses = computed(() => stockByWarehouse(this.batches(), this.names(), this.thresholds()));
  readonly warehouseRows = computed<Row[]>(() => this.warehouses().map((w) => ({ ...w })));
  readonly totalGrams = computed(() => this.warehouses().reduce((a, w) => a + w.stockGrams, 0));
  readonly totalText = computed(() =>
    this.canViewBatches ? S.kg(formatKg(this.totalGrams())) : S.NOT_AVAILABLE,
  );
  readonly status = computed<StockStatus>(() => overallStatus(this.warehouses(), this.thresholds()));

  readonly cropName = computed(
    () => this.crop()?.name ?? this.batches().find((b) => b.cropName)?.cropName ?? S.LOADING,
  );
  readonly categoryName = computed(() => this.categoryLabel() ?? S.NOT_AVAILABLE);
  readonly latestBatchId = computed(() => historyBatches(this.batches(), 1)[0]?.id ?? null);
  readonly linkedWarehouse = computed(() => {
    const list = this.warehouses();
    const focus = list.find((w) => w.warehouseId === this.focusWarehouseId);
    return (focus ?? list[0])?.warehouseName ?? S.NOT_AVAILABLE;
  });

  readonly infoRows = computed<InfoRow[]>(() => {
    const c = this.crop();
    const dash = S.NOT_AVAILABLE;
    const received = latestReceivedOn(this.batches());
    const updated = c !== null ? S.dateTime(c.updatedAt) : received !== null ? S.date(received) : dash;
    return [
      { label: S.INFO_NAME, value: this.cropName() },
      { label: S.INFO_ID, value: c?.code ?? dash },
      { label: S.INFO_CATEGORY, value: this.categoryName() },
      { label: S.INFO_GRADE, value: this.gradeText },
      { label: S.INFO_UNIT, value: c?.defaultUnit ?? S.UNIT_KG },
      { label: S.INFO_DESCRIPTION, value: c?.description ?? dash },
      { label: S.INFO_STATUS, value: S.STATUS[this.status()], badge: true },
      { label: S.INFO_CREATED_BY, value: c?.createdByName ?? dash },
      { label: S.INFO_UPDATED, value: updated },
    ];
  });

  readonly movements = computed(() => normalizeMovements(this.ledger(), this.names()));
  readonly historyRows = computed<Row[]>(() =>
    paginate(this.movements(), this.page(), PAGE_SIZE).map((m) => ({
      ...m,
      reference: referenceLabel(m.refType, m.refId, S.REF_PREFIXES),
    })),
  );
  readonly historyFooter = computed(() => {
    const total = this.movements().length;
    const first = total === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showingRecords(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });
  readonly historyPartial = computed(() => this.batches().length > HISTORY_BATCH_LIMIT);

  readonly warehouseColumns: readonly Column[] = [
    { key: 'warehouseName', header: S.COL_WAREHOUSE },
    { key: 'stockGrams', header: S.COL_AVAILABLE, align: 'right' },
  ];

  readonly historyColumns: readonly Column[] = [
    { key: 'at', header: S.COL_DATE },
    { key: 'type', header: S.COL_TYPE },
    { key: 'warehouseName', header: S.COL_WAREHOUSE },
    { key: 'deltaGrams', header: S.COL_QTY },
    { key: 'reference', header: S.COL_REFERENCE },
    { key: 'by', header: S.COL_UPDATED_BY },
  ];

  ngOnInit(): void {
    if (!this.canViewBatches || this.cropId === '') return;
    this.loadOverview();
    this.loadBatches();
    if (this.canEditCrop) this.loadCrop();
  }

  setPeriod(p: Period): void {
    this.period.set(p);
    this.page.set(1);
    this.loadHistory();
  }

  badge(status: StockStatus): string {
    return STATUS_BADGE[status];
  }

  toneBadge(type: unknown): string {
    return TONE_BADGE[movementTone(typeof type === 'string' ? type : '')];
  }

  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  kgText(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NOT_AVAILABLE;
  }

  dateTimeText(iso: unknown): string {
    return typeof iso === 'string' && iso !== '' ? S.dateTime(iso) : S.NOT_AVAILABLE;
  }

  isInflow(row: Row): boolean {
    const g = (row as unknown as Movement).deltaGrams;
    return g !== null && g >= 0;
  }

  deltaText(row: Row): string {
    const text = signedKg((row as unknown as Movement).deltaGrams);
    return text === null ? S.NOT_AVAILABLE : S.kg(text);
  }

  private loadOverview(): void {
    this.inventory
      .getOverview()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (o) => this.overview.set(o),
        error: () => this.loadError.set(true),
      });
  }

  private loadBatches(): void {
    this.inventory
      .listBatches({ cropId: this.cropId, grade: this.grade || undefined, limit: BATCH_PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.batches.set(res.items);
          this.loadHistory();
        },
        error: () => this.loadError.set(true),
      });
  }

  /** No `GET /admin/crop-master/{id}`: the list is read and the crop picked out (spec gap). */
  private loadCrop(): void {
    forkJoin([this.inventory.listCropMaster(), this.inventory.listCategories()])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([crops, cats]) => {
          const c = crops.items.find((x) => x.id === this.cropId) ?? null;
          this.crop.set(c);
          this.categoryLabel.set(c === null ? null : (cats.items.find((k) => k.id === c.categoryId)?.name ?? null));
        },
        error: () => this.loadError.set(true),
      });
  }

  /** One ledger read per recent batch (no crop filter on the ledger); a failed read is skipped. */
  private loadHistory(): void {
    if (!this.canViewLedger) return;
    const ids = historyBatches(this.batches(), HISTORY_BATCH_LIMIT).map((b) => b.id);
    if (ids.length === 0) {
      this.ledger.set([]);
      return;
    }
    const from = periodStart(this.period(), new Date());
    this.historyLoading.set(true);
    forkJoin(
      ids.map((id) =>
        this.inventory.listBatchLedger(id, { from, limit: LEDGER_PAGE_LIMIT }).pipe(
          catchError(() => {
            this.loadError.set(true);
            return of({ items: [] as LedgerRow[] });
          }),
        ),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pages) => {
        this.ledger.set(pages.flatMap((p) => p.items));
        this.historyLoading.set(false);
      });
  }
}
