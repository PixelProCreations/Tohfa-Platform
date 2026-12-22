/**
 * Warehouses list (route `/warehouses`, design "Warehouses").
 *
 * Reached from the sidebar's Inventory & Warehouse area and the Inventory dashboard's
 * "Warehouse Overview → View All" link; both, and this route's guard, use `warehouse.all.view`.
 *
 * Every figure comes from docs/openapi.yaml endpoints:
 * - Rows, Warehouse ID, Location, Staff, Status: `GET /warehouses` (`warehouse.all.view`; BR-23
 *   fixes four warehouses, so one page of 100 holds them all). Staff is `staffCount` (BR-132).
 * - Inventory and Capacity Utilization: `GET /warehouses/{id}/capacity` (`warehouse.own.view`,
 *   BR-66) per warehouse — `usedKg` and `utilizationPercent`. The bar turns to the near-full colour
 *   at the configured `thresholdPercent` (BR-131), never at a constant.
 * - KPI tiles are derived from the rows shown.
 *
 * Filters are a convenience only; scoping is server-side (BR-30).
 *
 * SPEC GAPS (shown honestly, not mocked):
 * - The row name and View open the Warehouse Profile (`/warehouses/:id`, `warehouse.own.view`);
 *   Edit opens `/warehouses/:id/edit` (`warehouse.profile.edit`). The kebab has no actions defined
 *   by the design, so it stays disabled.
 * - Location: `Warehouse` carries `city` only (no district), so "Ooty" is shown, not "Ooty, Nilgiris".
 * - Row subtitle: shows the warehouse type (Main / Sub); the design's "<name> Warehouse" is not a field.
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
import { catchError, map, switchMap } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
} from '../../shared/data-table/data-table.component';
import {
  barWidth,
  filterRows,
  formatKg,
  formatPercent,
  locationOptions,
  pageRange,
  paginate,
  summarize,
  toRows,
  type CapacityLike,
  type StatusFilter,
  type WarehouseListRow,
} from './warehouses-list.logic';
import { WAREHOUSES_STRINGS as S } from './warehouses.strings';
import { WarehousesService, type WarehouseItem } from './warehouses.service';

/** Rows per page. Four warehouses exist (BR-23); paging is kept for the shared table's footer. */
const PAGE_SIZE = 10;
/** `GET /warehouses` maximum page size. */
const LIST_LIMIT = 100;

interface Kpi {
  key: 'total' | 'inventory' | 'utilization' | 'staff';
  icon: string;
  label: string;
  value: string;
}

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
      .head-actions {
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }
      .head-actions .tohfa-btn-secondary {
        color: var(--tohfa-ink);
      }

      /* ---------- KPI tiles (tinted, as the design draws them) ---------- */
      .kpis {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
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
      .kpi-total {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
      }
      .kpi-total .tohfa-kpi-chip,
      .kpi-total .kpi-value {
        color: var(--ok);
      }
      .kpi-inventory {
        background: var(--info-bg);
        border-color: var(--info-bd);
      }
      .kpi-inventory .tohfa-kpi-chip,
      .kpi-inventory .kpi-value {
        color: var(--info);
      }
      .kpi-utilization {
        background: var(--warn-bg);
        border-color: var(--warn-bd);
      }
      .kpi-utilization .tohfa-kpi-chip,
      .kpi-utilization .kpi-value {
        color: var(--tohfa-amber-active);
      }
      .kpi-staff {
        background: var(--purple-bg);
        border-color: var(--purple-bd);
      }
      .kpi-staff .tohfa-kpi-chip,
      .kpi-staff .kpi-value {
        color: var(--purple);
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
      .sno,
      .inventory,
      .staff-count {
        font-weight: var(--fw-bold);
      }
      .location,
      .staff {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        color: var(--tohfa-brown);
        font-weight: var(--fw-semi);
      }
      .location .icon,
      .staff .icon {
        font-size: var(--icon-row-action);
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
      .kebab {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4);
        border: none;
        border-radius: var(--r-xs);
        background: transparent;
        color: var(--tohfa-muted);
        cursor: not-allowed;
      }
      .kebab .icon {
        font-size: var(--icon-btn);
      }

      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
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
      <div class="head-actions">
        <a *ngIf="canAddWarehouse" routerLink="/warehouses/new" class="tohfa-btn tohfa-btn-primary">
          <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.ADD_WAREHOUSE }}
        </a>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.LOAD_ERROR }}</p>
    <p class="tohfa-banner tohfa-banner-info" *ngIf="capacityPartial()" role="status">{{ S.CAPACITY_PARTIAL }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li *ngFor="let k of kpis()" class="kpi" [ngClass]="'kpi-' + k.key">
        <span class="tohfa-kpi-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value">{{ k.value }}</span>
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
      [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="sno" let-row><span class="sno">{{ row.sno }}</span></ng-template>
      <ng-template tohfaCell="name" let-row>
        <span class="wh">
          <span class="tohfa-kpi-chip" aria-hidden="true">
            <span class="material-symbols-outlined icon">warehouse</span>
          </span>
          <span>
            <a *ngIf="canView; else plainName" class="wh-name" [routerLink]="['/warehouses', row.id]">{{ row.name }}</a>
            <ng-template #plainName><span class="wh-name">{{ row.name }}</span></ng-template>
            <span class="wh-sub">{{ typeLabel(row.type) }}</span>
          </span>
        </span>
      </ng-template>
      <ng-template tohfaCell="code" let-row>
        <span class="tohfa-badge tohfa-badge-sm tohfa-badge-amber-tint">{{ row.code }}</span>
      </ng-template>
      <ng-template tohfaCell="city" let-row>
        <span class="location" *ngIf="row.city; else noCity">
          <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ row.city }}
        </span>
        <ng-template #noCity><span class="muted-text">{{ S.DASH }}</span></ng-template>
      </ng-template>
      <ng-template tohfaCell="inventoryGrams" let-row>
        <span [ngClass]="row.inventoryGrams === null ? 'muted-text' : 'inventory'">{{ kg(row.inventoryGrams) }}</span>
      </ng-template>
      <ng-template tohfaCell="utilization" let-row>
        <span
          *ngIf="row.utilization !== null; else notSet"
          class="util"
          [ngClass]="'tone-' + row.tone"
          [attr.title]="row.tone === 'near' ? S.NEAR_FULL : null"
        >
          <span class="util-value">{{ pct(row.utilization) }}</span>
          <span class="bar" aria-hidden="true"><span class="bar-fill" [style.width.%]="bar(row.utilization)"></span></span>
        </span>
        <ng-template #notSet><span class="muted-text">{{ S.NOT_SET }}</span></ng-template>
      </ng-template>
      <ng-template tohfaCell="staffCount" let-row>
        <span class="staff" [attr.aria-label]="staffLabel(row.staffCount)">
          <span class="material-symbols-outlined icon" aria-hidden="true">groups</span>
          <span class="staff-count">{{ row.staffCount }}</span>
        </span>
      </ng-template>
      <ng-template tohfaCell="isActive" let-row>
        <span class="tohfa-badge tohfa-badge-sm status" [ngClass]="row.isActive ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
          {{ row.isActive ? S.ACTIVE : S.INACTIVE }}
        </span>
      </ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions">
          <a
            *ngIf="canView"
            class="tohfa-btn tohfa-btn-outline-amber"
            [routerLink]="['/warehouses', row.id]"
            [attr.aria-label]="S.viewWarehouse(asText(row.name))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW }}
          </a>
          <a
            *ngIf="canEdit"
            class="tohfa-btn tohfa-btn-outline-amber"
            [routerLink]="['/warehouses', row.id, 'edit']"
            [attr.aria-label]="S.editWarehouse(asText(row.name))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.EDIT }}
          </a>
          <button
            type="button"
            class="kebab"
            aria-disabled="true"
            [title]="S.MORE_UNAVAILABLE"
            [attr.aria-label]="S.moreActions(asText(row.name))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
        </span>
      </ng-template>
    </tohfa-data-table>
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
  /** Same code as the `/warehouses/new` route guard (no create-warehouse code exists, BR-23). */
  readonly canAddWarehouse = this.rbac.canMutate('warehouse.capacity.set');
  /** GET /warehouses/{id}'s code, the Warehouse Profile route's guard (row name and View). */
  readonly canView = this.rbac.can('warehouse.own.view');
  /** PATCH /warehouses/{id}'s code; the Edit button shows only to roles that could edit. */
  readonly canEdit = this.rbac.canMutate('warehouse.profile.edit');
  /** GET /warehouses/{id}/capacity's code (inventory and utilization). */
  private readonly canViewCapacity = this.rbac.can('warehouse.own.view');

  readonly columns: readonly Column[] = [
    { key: 'sno', header: S.COL_NO },
    { key: 'name', header: S.COL_NAME },
    { key: 'code', header: S.COL_CODE },
    { key: 'city', header: S.COL_LOCATION },
    { key: 'inventoryGrams', header: S.COL_INVENTORY },
    { key: 'utilization', header: S.COL_UTILIZATION },
    { key: 'staffCount', header: S.COL_STAFF },
    { key: 'isActive', header: S.COL_STATUS },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  readonly warehouses = signal<WarehouseItem[]>([]);
  readonly capacities = signal<ReadonlyMap<string, CapacityLike>>(new Map());
  readonly loading = signal(false);
  readonly loadError = signal(false);
  readonly capacityPartial = signal(false);

  readonly query = signal('');
  readonly status = signal<StatusFilter>('');
  readonly location = signal('');
  readonly page = signal(1);

  readonly rows = computed(() => toRows(this.warehouses(), this.capacities()));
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

  readonly kpis = computed((): Kpi[] => {
    const s = summarize(this.filtered());
    return [
      { key: 'total', icon: 'warehouse', label: S.KPI_TOTAL, value: String(s.total) },
      {
        key: 'inventory',
        icon: 'inventory_2',
        label: S.KPI_INVENTORY,
        value: s.inventoryGrams === null ? S.DASH : S.kg(formatKg(s.inventoryGrams)),
      },
      {
        key: 'utilization',
        icon: 'stacks',
        label: S.KPI_UTILIZATION,
        value: s.avgUtilization === null ? S.DASH : S.percent(formatPercent(s.avgUtilization)),
      },
      { key: 'staff', icon: 'groups', label: S.KPI_STAFF, value: String(s.staff) },
    ];
  });

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => this.fromDashboard.set(params.get('from') === 'dashboard'));
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    this.capacityPartial.set(false);
    this.warehousesService
      .list({ pageSize: LIST_LIMIT })
      .pipe(
        switchMap((res) => {
          const ids = res.items.map((w) => w.id);
          if (!this.canViewCapacity || ids.length === 0) {
            return of({ items: res.items, capacities: [] as (CapacityLike | null)[] });
          }
          // Four fixed warehouses (BR-23), so at most four calls. One failure blanks only its row.
          return forkJoin(
            ids.map((id) => this.warehousesService.capacity(id).pipe(catchError(() => of(null)))),
          ).pipe(map((capacities) => ({ items: res.items, capacities })));
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ items, capacities }) => {
          const byId = new Map<string, CapacityLike>();
          for (const c of capacities) if (c !== null) byId.set(c.warehouseId, c);
          this.warehouses.set(items);
          this.capacities.set(byId);
          this.capacityPartial.set(capacities.some((c) => c === null));
          this.page.set(1);
          this.loading.set(false);
        },
        error: () => {
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  // The shared table hands templates `Row` (values typed `unknown`); these narrow them back.

  typeLabel(type: unknown): string {
    return type === 'MAIN' || type === 'SUB' ? S.TYPE[type as WarehouseListRow['type']] : '';
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.DASH;
  }

  pct(value: unknown): string {
    return typeof value === 'number' ? S.percent(formatPercent(value)) : S.DASH;
  }

  bar(value: unknown): number {
    return barWidth(typeof value === 'number' ? value : null);
  }

  staffLabel(count: unknown): string {
    return S.staffLabel(typeof count === 'number' ? count : 0);
  }

  /** Template rows are `unknown`-typed by the shared table; strings for aria labels. */
  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }
}
