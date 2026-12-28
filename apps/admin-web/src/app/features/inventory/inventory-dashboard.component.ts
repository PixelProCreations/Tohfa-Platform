/**
 * Inventory & Warehouse → dashboard (design "Inventory & Warehouse").
 *
 * Every figure is read from docs/openapi.yaml endpoints, inside the caller's warehouse scope
 * (scoping is server-side, BR-30; the filters here are convenience only):
 * - KPIs: `GET /admin/inventory/overview` (BR-116 / BR-165, `inventory.batch.view`), the ACTIVE
 *   batches of `GET /admin/batches`, and `GET /warehouse-transfers?status=IN_TRANSIT`
 *   (`transfer.inter_warehouse.view`) for transfers awaiting receipt.
 * - Warehouse Overview: the overview's warehouses + `GET /warehouses/{id}/capacity` (BR-66,
 *   `warehouse.own.view`) — four fixed warehouses (BR-23), so four calls at most.
 * - Stock Items / Stock Alerts: ACTIVE batches grouped by warehouse + crop + grade (the BR-77e
 *   grouping), classified against the overview's configured thresholds. A missing threshold shows
 *   "Not configured" (BR-116c), never a constant. A row opens the crop detail page.
 * - Category: `GET /admin/crop-master` (`admin.crop_taxonomy.manage`) names each crop's
 *   `categoryId`, and the public `GET /catalog/categories` names the category.
 *
 * SPEC GAPS (shown honestly, not mocked):
 * - Category for warehouse roles: `Batch` carries no crop category and `/admin/crop-master` is not
 *   readable without `admin.crop_taxonomy.manage`, so the column shows "—" and the filter is disabled.
 * - Last Updated: `Batch` has only the `receivedOn` date, so no time of day is shown.
 * - Edit / delete on an item: stock changes only through the ledger and approved adjustments
 *   (BR-37). Edit opens the crop detail page; delete is shown disabled with the reason.
 * - Item thumbnails: no crop image URL exists on `Batch` or `CropMaster`, so a placeholder shows.
 * - Quick links (INVENTORY_QUICK_LINKS) with no admin-web screen yet render disabled with an
 *   explanation. Stock Overview opens /inventory/overview; Inter-Warehouse Transfers opens /transfers.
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
import { forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import {
  INVENTORY_QUICK_LINKS,
  aggregateItems,
  categoryOptions,
  filterItems,
  formatKg,
  paginate,
  parseKgToGrams,
  stockAlerts,
  sumKg,
  utilizationPercent,
  withCategories,
  type BatchLike,
  type CropCategory,
  type InventoryItem,
  type QuickLink,
  type StockStatus,
  type StockThresholds,
} from './inventory-dashboard.logic';
import { INVENTORY_DASHBOARD_STRINGS as S } from './inventory-dashboard.strings';
import {
  AdminInventoryService,
  type InventoryOverview,
  type WarehouseCapacity,
} from './inventory.service';

/** Rows per page of the items table (the design shows seven). */
const PAGE_SIZE = 7;
/** Page buttons shown in the items pager (the design shows five). */
const PAGE_WINDOW = 5;
/** How many alerts the Stock Alerts card lists. */
const ALERT_LIMIT = 5;
/** `GET /admin/batches` maximum page size (LimitParam). */
const BATCH_PAGE_LIMIT = 100;

interface Kpi {
  icon: string;
  label: string;
  value: string;
  /** True when the value is the "Not configured" message rather than a figure. */
  muted: boolean;
}

type WarehouseRow = {
  warehouseId: string;
  name: string;
  stockGrams: number | null;
  capacityGrams: number | null;
  utilization: number | null;
  nearFull: boolean;
};

type ItemRow = InventoryItem & { sno: number };

const STATUS_BADGE: Readonly<Record<StockStatus, string>> = {
  LOW_STOCK: 'tohfa-badge-danger',
  REORDER_SOON: 'tohfa-badge-warning',
  IN_STOCK: 'tohfa-badge-success',
  NOT_CONFIGURED: 'tohfa-badge-neutral',
};

const PERCENT = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

@Component({
  selector: 'tohfa-inventory-dashboard',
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

      /* ---------- Header ---------- */
      .page-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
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
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-10);
      }
      .head-actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .tohfa-btn-outline-amber {
        padding: 0 var(--space-16);
        font-size: var(--fs-cell);
      }

      /* ---------- KPI tiles ---------- */
      .kpis {
        display: grid;
        grid-template-columns: var(--layout-kpi-cols);
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .kpi {
        display: flex;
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
      .kpi-value {
        display: block;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .kpi-value.muted {
        font-size: var(--fs-cell);
      }
      .kpi-label {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }

      /* ---------- Section headings ---------- */
      .section-title {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .comparison {
        display: grid;
        grid-template-columns: var(--layout-dashboard-row);
        gap: var(--space-14);
        align-items: start;
      }
      .panel {
        padding: 0;
        overflow: hidden;
      }
      .panel-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        padding: var(--space-12) var(--space-16);
        background: var(--tohfa-amber-tint);
      }
      .panel-title {
        margin: 0;
        font-size: var(--fs-body);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }
      .panel-link {
        font-size: var(--fs-cap);
        color: var(--tohfa-amber-active);
      }
      .panel-body {
        padding: var(--space-8) var(--space-16) var(--space-12);
      }
      .wh-name {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        font-weight: var(--fw-semi);
      }
      .wh-name .icon {
        font-size: var(--icon-row-action);
        color: var(--tohfa-amber);
      }
      .near-full {
        color: var(--warn);
        font-weight: var(--fw-bold);
      }
      .muted-text {
        color: var(--tohfa-muted);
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

      /* Stock alerts */
      .alerts {
        display: flex;
        flex-direction: column;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .alert {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) auto auto;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-10) 0;
        border-bottom: var(--border-divider);
      }
      .alert:last-child {
        border-bottom: none;
      }
      .alert-name {
        display: block;
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .alert-sub {
        display: block;
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .alert-qty {
        font-size: var(--fs-cell);
        font-weight: var(--fw-xbold);
        white-space: nowrap;
      }
      .empty-note {
        margin: 0;
        padding: var(--space-12) 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* ---------- Items ---------- */
      .items-head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-10);
      }
      .filters .tohfa-input {
        width: auto;
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-dense);
      }
      .filters select.tohfa-input:disabled {
        cursor: not-allowed;
      }
      .search {
        position: relative;
        display: flex;
        align-items: center;
      }
      .search .icon {
        position: absolute;
        left: var(--space-10);
        color: var(--tohfa-muted);
        pointer-events: none;
      }
      .search .tohfa-input {
        padding-left: var(--space-32);
      }
      .filters .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .item {
        display: inline-flex;
        align-items: center;
        gap: var(--space-10);
      }
      .thumb {
        flex: none;
        background: var(--tohfa-page);
        border: var(--border-card);
        color: var(--tohfa-muted);
      }
      .thumb .icon {
        font-size: var(--icon-row-action);
      }
      .item-name {
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }
      a.item-name:hover {
        color: var(--tohfa-brown);
      }
      .row-actions {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
      }
      .row-icon.edit {
        color: var(--tohfa-amber);
      }
      .row-icon.delete {
        border: none;
        background: transparent;
        color: var(--err);
        cursor: not-allowed;
        opacity: 0.6;
      }
      .row-icon.more {
        color: var(--tohfa-amber);
      }
      .brown {
        color: var(--tohfa-brown);
      }
      .stock {
        font-weight: var(--fw-bold);
      }
      .note {
        margin: var(--space-8) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }

      /* ---------- Quick links ---------- */
      .quick {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .ql {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-8);
        width: 100%;
        height: 100%;
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-16) var(--space-10);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        text-align: center;
        cursor: pointer;
      }
      .ql:hover {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .ql .icon {
        font-size: var(--icon-nav);
        color: var(--tohfa-amber);
      }
      .ql[aria-disabled='true'] {
        color: var(--tohfa-muted);
        cursor: not-allowed;
      }
      .ql[aria-disabled='true'] .icon {
        color: var(--tohfa-muted);
      }

      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
        .comparison {
          grid-template-columns: minmax(0, 1fr);
        }
        .quick {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div>
        <h1 class="page-title">{{ S.TITLE }}</h1>
      </div>
      <div class="head-actions">
        <a *ngIf="canReceive" routerLink="/goods-receipts" class="tohfa-btn tohfa-btn-primary">
          <span class="material-symbols-outlined icon" aria-hidden="true">local_shipping</span>{{ S.INCOMING_SHIPMENTS }}
        </a>
        <a *ngIf="canAddWarehouse" routerLink="/warehouses/new" [queryParams]="{ from: 'inventory' }" class="tohfa-btn tohfa-btn-outline-amber">
          <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.ADD_WAREHOUSE }}
        </a>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-info" *ngIf="!canViewBatches" role="status">{{ S.NO_ACCESS }}</p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.LOAD_ERROR }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
        <span class="tohfa-kpi-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-value" [class.muted]="k.muted">{{ k.value }}</span>
          <span class="kpi-label">{{ k.label }}</span>
        </span>
      </li>
    </ul>

    <h2 class="section-title">{{ S.COMPARISON }}</h2>
    <div class="comparison">
      <section class="tohfa-card panel" aria-labelledby="inv-wh-title">
        <div class="panel-head">
          <h3 class="panel-title" id="inv-wh-title">{{ S.WAREHOUSE_OVERVIEW }}</h3>
          <a *ngIf="canViewAllWarehouses" routerLink="/warehouses" class="panel-link">{{ S.VIEW_ALL }}</a>
        </div>
        <div class="panel-body">
          <tohfa-data-table [embedded]="true" [columns]="warehouseColumns" [rows]="warehouseRows()" [emptyMessage]="S.NO_WAREHOUSES">
            <ng-template tohfaCell="name" let-row>
              <span class="wh-name">
                <span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span>{{ row.name }}
              </span>
            </ng-template>
            <ng-template tohfaCell="utilization" let-row>
              <span *ngIf="row.utilization !== null; else notSet" [class.near-full]="row.nearFull" [attr.title]="row.nearFull ? S.NEAR_FULL : null">
                {{ percent(row) }}
              </span>
              <ng-template #notSet><span class="muted-text">{{ S.NOT_SET }}</span></ng-template>
            </ng-template>
            <ng-template tohfaCell="warehouseId" let-row>
              <a
                *ngIf="canViewCapacity || canViewAllWarehouses"
                [routerLink]="['/warehouses', asText(row.warehouseId)]"
                class="row-icon more"
                [attr.aria-label]="S.warehouseActions(asText(row.name))"
              >
                <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
              </a>
            </ng-template>
          </tohfa-data-table>
        </div>
      </section>

      <section class="tohfa-card panel" aria-labelledby="inv-alerts-title">
        <div class="panel-head">
          <h3 class="panel-title" id="inv-alerts-title">{{ S.STOCK_ALERTS }}</h3>
          <a *ngIf="canViewBatches" routerLink="/inventory/stock" [queryParams]="{ tab: 'stock' }" class="panel-link">{{ S.VIEW_ALL }}</a>
        </div>
        <div class="panel-body">
          <ul class="alerts" *ngIf="alerts().length > 0; else noAlerts">
            <li class="alert" *ngFor="let a of alerts()" [attr.title]="a.warehouseName">
              <span class="tohfa-kpi-chip thumb" role="img" [attr.aria-label]="S.CROP_IMAGE">
                <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
              </span>
              <span>
                <a class="alert-name item-name" [routerLink]="cropLink(a)" [queryParams]="cropQuery(a)">{{ a.cropName }}</a>
                <span class="alert-sub">{{ S.grade(a.grade) }}</span>
              </span>
              <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(a.status)">{{ S.STATUS[a.status] }}</span>
              <span class="alert-qty">{{ S.kg(kg(a.stockGrams)) }}</span>
            </li>
          </ul>
          <ng-template #noAlerts>
            <p class="empty-note">{{ thresholdsConfigured() ? S.NO_ALERTS : S.ALERTS_NOT_CONFIGURED }}</p>
          </ng-template>
        </div>
      </section>
    </div>

    <section aria-labelledby="inv-items-title">
      <div class="items-head">
        <h2 class="section-title" id="inv-items-title">{{ S.itemsTitle(filtered().length) }}</h2>
        <div class="filters">
          <label class="visually-hidden" for="inv-category">{{ S.FILTER_CATEGORY }}</label>
          <select
            id="inv-category"
            class="tohfa-input"
            [disabled]="categories().length === 0"
            [attr.title]="categories().length === 0 ? S.CATEGORY_GAP : null"
            [ngModel]="categoryFilter()"
            (ngModelChange)="categoryFilter.set($event); page.set(1)"
          >
            <option value="">{{ S.ALL_CATEGORIES }}</option>
            <option *ngFor="let c of categories()" [value]="c.id">{{ c.name }}</option>
          </select>
          <label class="visually-hidden" for="inv-warehouse">{{ S.FILTER_WAREHOUSE }}</label>
          <select
            id="inv-warehouse"
            class="tohfa-input"
            [ngModel]="warehouseFilter()"
            (ngModelChange)="warehouseFilter.set($event); page.set(1)"
          >
            <option value="">{{ S.ALL_WAREHOUSES }}</option>
            <option *ngFor="let w of overview()?.warehouses ?? []" [value]="w.warehouseId">{{ w.name }}</option>
          </select>
          <div class="search">
            <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
            <label class="visually-hidden" for="inv-search">{{ S.SEARCH_LABEL }}</label>
            <input
              id="inv-search"
              type="search"
              class="tohfa-input"
              [placeholder]="S.SEARCH_PLACEHOLDER"
              [ngModel]="query()"
              (ngModelChange)="query.set($event); page.set(1)"
            />
          </div>
        </div>
      </div>
    </section>

    <div>
      <tohfa-data-table
        [columns]="itemColumns"
        [headerTint]="true"
        [iconPager]="true"
        [pageWindowSize]="pageWindow"
        [rows]="pageRows()"
        [total]="filtered().length"
        [page]="page()"
        [pageSize]="pageSize"
        [footerLabel]="footer()"
        [prevLabel]="S.PREV_PAGE"
        [nextLabel]="S.NEXT_PAGE"
        [emptyMessage]="batchesLoading() ? S.ITEMS_LOADING : S.ITEMS_EMPTY"
        (pageChange)="page.set($event)"
      >
        <ng-template tohfaCell="cropName" let-row>
          <span class="item">
            <span class="tohfa-kpi-chip thumb" role="img" [attr.aria-label]="S.CROP_IMAGE">
              <span class="material-symbols-outlined icon" aria-hidden="true">image</span>
            </span>
            <a class="item-name" [routerLink]="cropLink(row)" [queryParams]="cropQuery(row)" [attr.aria-label]="S.openCrop(asText(row.cropName))">{{ row.cropName }}</a>
          </span>
        </ng-template>
        <ng-template tohfaCell="warehouseName" let-row><span class="brown">{{ row.warehouseName }}</span></ng-template>
        <ng-template tohfaCell="stockGrams" let-row><span class="stock">{{ S.kg(kg(row.stockGrams)) }}</span></ng-template>
        <ng-template tohfaCell="status" let-row>
          <span class="tohfa-badge tohfa-badge-sm" [ngClass]="badge(row.status)">{{ statusLabel(row) }}</span>
        </ng-template>
        <ng-template tohfaCell="latestBatchId" let-row>
          <span class="row-actions">
            <a [routerLink]="cropLink(row)" [queryParams]="cropQuery(row)" class="row-icon edit" [attr.aria-label]="S.editItem(asText(row.cropName))">
              <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>
            </a>
            <!-- Stock is never deleted (BR-37): the control is shown, disabled, with the reason. -->
            <button type="button" class="row-icon delete" aria-disabled="true" [title]="S.DELETE_HINT" [attr.aria-label]="S.deleteItem(asText(row.cropName))">
              <span class="material-symbols-outlined icon" aria-hidden="true">delete</span>
            </button>
          </span>
        </ng-template>
      </tohfa-data-table>
      <p class="note" *ngIf="batchesTruncated()">{{ S.BATCHES_TRUNCATED(batchLimit) }}</p>
    </div>

    <section aria-labelledby="inv-quick-title">
      <h2 class="section-title" id="inv-quick-title">{{ S.QUICK_LINKS }}</h2>
    </section>
    <ul class="quick">
      <li *ngFor="let q of quickLinks">
        <a *ngIf="q.route !== null; else quickModalBtn" [routerLink]="q.route" class="ql">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ q.icon }}</span>{{ q.label }}
        </a>
        <ng-template #quickModalBtn>
          <button type="button" class="ql" (click)="openQuickModal(q.label)">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ q.icon }}</span>{{ q.label }}
          </button>
        </ng-template>
      </li>
    </ul>

    <div class="tohfa-dialog-scrim" *ngIf="activeQuickModal() as modal" (click)="activeQuickModal.set(null)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px;">
          <h3 style="margin: 0; font-size: 16px; font-weight: 800;">{{ modal.title }}</h3>
          <button type="button" class="tohfa-btn tohfa-btn-secondary" style="min-height: 32px; padding: 0 10px;" (click)="activeQuickModal.set(null)">Close</button>
        </div>
        <p style="margin: 0 0 14px; font-size: 13px; color: var(--tohfa-slate);">{{ modal.summary }}</p>
        <div style="display: flex; justify-content: flex-end; gap: 10px;">
          <a *ngIf="modal.link" [routerLink]="modal.link" [queryParams]="modal.query ?? null" class="tohfa-btn tohfa-btn-primary" (click)="activeQuickModal.set(null)">{{ modal.actionLabel }}</a>
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="activeQuickModal.set(null)">Done</button>
        </div>
      </div>
    </div>
  `,
})
export class InventoryDashboardComponent implements OnInit {
  private readonly inventory = inject(AdminInventoryService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly pageWindow = PAGE_WINDOW;
  readonly batchLimit = BATCH_PAGE_LIMIT;

  // UI gating only; every call is re-checked by the API's requirePermission.
  readonly canViewBatches = this.rbac.can('inventory.batch.view');
  readonly canViewCapacity = this.rbac.can('warehouse.own.view');
  readonly canViewTransfers = this.rbac.can('transfer.inter_warehouse.view');
  readonly canViewAllWarehouses = this.rbac.can('warehouse.all.view');
  readonly canReceive = this.rbac.can('inventory.goods_receipt.record');
  /** Crop categories come from the crop taxonomy, readable only with this code. */
  readonly canReadTaxonomy = this.rbac.can('admin.crop_taxonomy.manage');
  /** No create-warehouse code exists (BR-23); the wizard is gated on the warehouse-management code. */
  readonly canAddWarehouse = this.rbac.canMutate('warehouse.capacity.set');

  readonly overview = signal<InventoryOverview | null>(null);
  readonly capacities = signal<ReadonlyMap<string, WarehouseCapacity>>(new Map());
  readonly batches = signal<BatchLike[]>([]);
  readonly batchesLoading = signal(false);
  readonly batchesTruncated = signal(false);
  readonly inTransit = signal<number | null>(null);
  readonly loadError = signal(false);

  readonly cropCategories = signal<ReadonlyMap<string, CropCategory>>(new Map());
  readonly warehouseFilter = signal('');
  readonly categoryFilter = signal('');
  readonly query = signal('');
  readonly page = signal(1);

  readonly thresholds = computed<StockThresholds>(() => {
    const t = this.overview()?.thresholds;
    return {
      lowGrams: parseKgToGrams(t?.lowStockThresholdKg),
      criticalGrams: parseKgToGrams(t?.criticalStockThresholdKg),
    };
  });
  readonly thresholdsConfigured = computed(() => {
    const t = this.thresholds();
    return t.lowGrams !== null || t.criticalGrams !== null;
  });

  readonly items = computed(() => {
    const names = new Map((this.overview()?.warehouses ?? []).map((w) => [w.warehouseId, w.name]));
    return withCategories(aggregateItems(this.batches(), names, this.thresholds()), this.cropCategories());
  });
  readonly categories = computed(() => categoryOptions(this.items()));
  readonly filtered = computed(() =>
    filterItems(this.items(), {
      warehouseId: this.warehouseFilter(),
      query: this.query(),
      categoryId: this.categoryFilter(),
    }),
  );
  readonly pageRows = computed<Row[]>(() => {
    const first = (this.page() - 1) * PAGE_SIZE;
    return paginate(this.filtered(), this.page(), PAGE_SIZE).map(
      (item, i): ItemRow => ({ ...item, sno: first + i + 1 }),
    );
  });
  readonly footer = computed(() => {
    const total = this.filtered().length;
    const first = total === 0 ? 0 : (this.page() - 1) * PAGE_SIZE + 1;
    return S.showing(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });
  readonly alerts = computed(() => stockAlerts(this.items(), ALERT_LIMIT));

  readonly warehouseRows = computed<Row[]>(() =>
    (this.overview()?.warehouses ?? []).map((w): WarehouseRow => {
      const cap = this.capacities().get(w.warehouseId);
      const capacityGrams = parseKgToGrams(cap?.capacityKg);
      // Stock here is the capacity read's on-hand `usedKg`, so stock, capacity and utilization agree.
      const stockGrams = cap ? parseKgToGrams(cap.usedKg) : parseKgToGrams(w.availableQtyKg);
      const utilization = cap?.utilizationPercent ?? (stockGrams === null ? null : utilizationPercent(stockGrams, capacityGrams));
      const threshold = cap?.thresholdPercent ?? null;
      return {
        warehouseId: w.warehouseId,
        name: w.name,
        stockGrams,
        capacityGrams,
        utilization,
        nearFull: utilization !== null && threshold !== null && utilization >= threshold,
      };
    }),
  );

  readonly kpis = computed<Kpi[]>(() => {
    const o = this.overview();
    const dash = S.NOT_AVAILABLE;
    const count = (n: number | null | undefined, nullMeansUnconfigured: boolean): Pick<Kpi, 'value' | 'muted'> => {
      if (o === null || n === undefined) return { value: dash, muted: false };
      if (n === null) return nullMeansUnconfigured ? { value: S.NOT_CONFIGURED, muted: true } : { value: dash, muted: false };
      return { value: String(n), muted: false };
    };
    const batchCount = this.batches().length;
    const transfers = this.inTransit();
    return [
      {
        icon: 'inventory_2',
        label: S.KPI_TOTAL_STOCK,
        value: o === null ? dash : S.kg(formatKg(sumKg(o.warehouses.map((w) => w.availableQtyKg)))),
        muted: false,
      },
      {
        icon: 'package_2',
        label: S.KPI_BATCHES,
        value: !this.canViewBatches || this.batchesLoading() ? dash : this.batchesTruncated() ? S.atLeast(batchCount) : String(batchCount),
        muted: false,
      },
      { icon: 'warning', label: S.KPI_LOW_STOCK, ...count(o?.lowStockCount, true) },
      { icon: 'fact_check', label: S.KPI_PENDING_VERIFICATION, ...count(o?.unreconciledVerificationCount, false) },
      { icon: 'description', label: S.KPI_PENDING_TRANSFERS, value: transfers === null ? dash : String(transfers), muted: false },
      { icon: 'error', label: S.KPI_DISCREPANCIES, ...count(o?.varianceUnreconciledVerificationCount, false) },
    ];
  });

  readonly warehouseColumns: readonly Column[] = [
    { key: 'name', header: S.COL_WAREHOUSE },
    { key: 'stockGrams', header: S.COL_STOCK_KG, format: (v) => this.kgOrDash(v) },
    { key: 'capacityGrams', header: S.COL_CAPACITY_KG, format: (v) => (v === null ? S.NOT_SET : this.kgOrDash(v)) },
    { key: 'utilization', header: S.COL_UTILIZATION },
    { key: 'warehouseId', header: S.COL_ACTIONS },
  ];

  readonly itemColumns: readonly Column[] = [
    { key: 'sno', header: S.COL_SNO },
    { key: 'cropName', header: S.COL_ITEM },
    // Named from the crop taxonomy when the role can read it; otherwise a spec gap (header comment).
    { key: 'categoryName', header: S.COL_CATEGORY, format: (v) => (typeof v === 'string' ? v : S.NOT_AVAILABLE) },
    { key: 'grade', header: S.COL_GRADE, format: (v) => S.grade(String(v)) },
    { key: 'warehouseName', header: S.COL_WAREHOUSE },
    { key: 'stockGrams', header: S.COL_STOCK_KG },
    { key: 'status', header: S.COL_STATUS },
    { key: 'lastUpdated', header: S.COL_LAST_UPDATED, format: (v) => S.date(String(v)) },
    { key: 'latestBatchId', header: S.COL_ACTIONS },
  ];

  readonly quickLinks: readonly QuickLink[] = INVENTORY_QUICK_LINKS.filter((q) => this.rbac.can(q.permission));
  readonly activeQuickModal = signal<{ title: string; summary: string; link: string | null; query?: Record<string, string>; actionLabel?: string } | null>(null);

  openQuickModal(label: string): void {
    if (label === S.QL_ISSUES) {
      this.activeQuickModal.set({
        title: 'Operations Issues',
        summary: 'Review unresolved stock discrepancies, verification variances, and low-stock alerts in the Stock Verification workspace.',
        link: '/inventory/stock',
        query: { tab: 'verify' },
        actionLabel: 'Open Verification',
      });
      return;
    }
    if (label === S.QL_DAILY_SUMMARY) {
      this.activeQuickModal.set({
        title: 'Daily Cash & Inventory Summary',
        summary: `Total Available Stock: ${this.kpis()[0]?.value ?? '—'} · Pending Transfer Receipts: ${this.kpis()[4]?.value ?? '0'} · Discrepancies: ${this.kpis()[5]?.value ?? '0'}.`,
        // The module's own gate: without it there is no link, not a refused page.
        link: this.rbac.can('payout.dues.view') ? '/payouts' : null,
        query: { tab: 'daily-cash' },
        actionLabel: 'Open Finance Summary',
      });
      return;
    }
    this.activeQuickModal.set({
      title: 'Wallet Cash Top-Up History',
      summary: 'View recent customer wallet cash top-up entries or record a new cash top-up receipt.',
      link: '/customers',
      query: { view: 'customer_list' },
      actionLabel: 'Open Cash Top-Up',
    });
  }

  ngOnInit(): void {
    if (this.canViewBatches) {
      this.loadOverview();
      this.loadBatches();
    }
    if (this.canViewTransfers) this.loadTransfers();
    if (this.canReadTaxonomy) this.loadCategories();
  }

  /** The crop detail route of an item. */
  cropLink(row: Row | InventoryItem): string[] {
    return ['/inventory/crops', (row as InventoryItem).cropId];
  }

  /** Opens the crop detail on the item's grade and warehouse. */
  cropQuery(row: Row | InventoryItem): Record<string, string> {
    const r = row as InventoryItem;
    return { grade: r.grade, warehouseId: r.warehouseId };
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? formatKg(grams) : S.NOT_AVAILABLE;
  }

  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  percent(row: Row): string {
    const u = (row as WarehouseRow).utilization;
    return u === null ? S.NOT_SET : S.percent(PERCENT.format(u));
  }

  badge(status: unknown): string {
    return STATUS_BADGE[status as StockStatus] ?? STATUS_BADGE.NOT_CONFIGURED;
  }

  statusLabel(row: Row): string {
    return S.STATUS[(row as ItemRow).status];
  }

  private kgOrDash(value: unknown): string {
    return typeof value === 'number' ? S.kg(formatKg(value)) : S.NOT_AVAILABLE;
  }

  private loadOverview(): void {
    this.inventory
      .getOverview()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (o) => {
          this.overview.set(o);
          this.loadCapacities(o.warehouses.map((w) => w.warehouseId));
        },
        error: () => this.loadError.set(true),
      });
  }

  /** One capacity read per warehouse in scope (at most four, BR-23); a failed one leaves its row blank. */
  private loadCapacities(ids: readonly string[]): void {
    if (!this.canViewCapacity || ids.length === 0) return;
    forkJoin(
      ids.map((id) =>
        this.inventory.getWarehouseCapacity(id).pipe(
          catchError(() => {
            this.loadError.set(true);
            return of(null);
          }),
        ),
      ),
    )
      .pipe(
        map((list) => new Map(list.filter((c): c is WarehouseCapacity => c !== null).map((c) => [c.warehouseId, c]))),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((caps) => this.capacities.set(caps));
  }

  private loadBatches(): void {
    this.batchesLoading.set(true);
    this.inventory
      .listBatches({ status: 'ACTIVE', limit: BATCH_PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.batches.set(res.items);
          this.batchesTruncated.set(res.page?.hasMore === true);
          this.batchesLoading.set(false);
        },
        error: () => {
          this.batchesLoading.set(false);
          this.loadError.set(true);
        },
      });
  }

  /** Crop → category, from the crop taxonomy and the public category names. A failure leaves "—". */
  private loadCategories(): void {
    forkJoin([this.inventory.listCropMaster(), this.inventory.listCategories()])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ([crops, cats]) => {
          const names = new Map(cats.items.map((c) => [c.id, c.name]));
          const byCrop = new Map<string, CropCategory>();
          for (const c of crops.items) {
            const name = names.get(c.categoryId);
            if (name !== undefined) byCrop.set(c.id, { categoryId: c.categoryId, categoryName: name });
          }
          this.cropCategories.set(byCrop);
        },
        error: () => this.loadError.set(true),
      });
  }

  private loadTransfers(): void {
    this.inventory
      .countTransfers('IN_TRANSIT')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.inTransit.set(res.total),
        error: () => this.loadError.set(true),
      });
  }
}
