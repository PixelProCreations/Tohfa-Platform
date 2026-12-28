/**
 * Inventory & Warehouse → Storage Locations: every warehouse's storage locations (BR-125), grouped
 * by warehouse in collapsible cards, with stock status and capacity utilization (BR-66).
 *
 * Data is live, served by `StorageLocationsService` (see that file and
 * warehouse-storage-data.service.ts for the endpoints and what the API cannot supply). Search and filters apply as they change and run
 * through storage-locations.logic.ts; they are convenience only — what a role may see is decided
 * server-side (BR-30). `?warehouse=<id>` (from Warehouse Capacity → View Details) presets the
 * warehouse filter.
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
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { formatKg } from './inventory-dashboard.logic';
import {
  EMPTY_LOCATION_FILTER,
  filterLocations,
  groupLocations,
  locationSummary,
  locationTypes,
  type LocationFilter,
  type LocationRow,
  type LocationStatus,
  type StorageLocation,
  type StorageWarehouse,
} from './storage-locations.logic';
import { ReadableWarehousesService } from './readable-warehouses.service';
import { StorageLocationsService } from './storage-locations.service';
import { STORAGE_LOCATIONS_STRINGS as S } from './storage-locations.strings';
import { barWidthPercent } from './warehouse-capacity.logic';

const STATUSES: readonly LocationStatus[] = ['OCCUPIED', 'EMPTY', 'INACTIVE'];

interface Kpi {
  icon: string;
  tone: 'amber' | 'purple' | 'ok' | 'err';
  label: string;
  value: string;
}

@Component({
  selector: 'tohfa-storage-locations',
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
      .back {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        align-self: flex-start;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .back:hover {
        color: var(--tohfa-brown);
        text-decoration: none;
      }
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
      .page-subtitle {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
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
        padding: var(--space-16);
      }
      .kpi .tohfa-kpi-chip {
        flex: none;
        width: var(--space-32);
        height: var(--space-32);
      }
      .tone-amber {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .tone-purple {
        background: var(--purple-bg);
        color: var(--purple);
      }
      .tone-ok {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .tone-err {
        background: var(--err-bg);
        color: var(--err);
      }
      .kpi-value {
        display: block;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.1;
      }
      .kpi-label {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }

      /* ---------- Filters ---------- */
      .filters {
        display: grid;
        grid-template-columns: minmax(0, 1.6fr) repeat(3, minmax(0, 1fr)) auto;
        align-items: end;
        gap: var(--space-10);
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        min-width: 0;
      }
      .field-label {
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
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
        width: 100%;
        padding-left: var(--space-32);
        font-weight: var(--fw-regular);
      }
      .clear {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
        white-space: nowrap;
      }
      .visually-hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }

      /* ---------- Warehouse groups ---------- */
      .groups {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
      }
      .group {
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
        padding: var(--space-14) var(--space-16);
      }
      .group-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .group-title {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        font-size: var(--fs-section);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .group-title .icon {
        color: var(--tohfa-amber);
      }
      .toggle {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        padding: var(--space-4) var(--space-6);
        border: none;
        border-radius: var(--r-xs);
        background: transparent;
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-brown);
        cursor: pointer;
      }
      .toggle:hover {
        background: var(--tohfa-page);
      }
      .toggle:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .toggle .icon {
        font-size: var(--icon-chevron);
      }
      .empty {
        margin: 0;
        padding: var(--space-24);
        text-align: center;
        color: var(--tohfa-slate);
        font-size: var(--fs-cell);
      }

      /* ---------- Table cells ---------- */
      .sno,
      .strong {
        font-weight: var(--fw-bold);
      }
      .name {
        font-weight: var(--fw-xbold);
      }
      .util {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        min-width: calc(var(--space-32) * 5);
      }
      .util-text {
        font-size: var(--fs-badge);
        font-weight: var(--fw-xbold);
      }
      .bar {
        height: var(--space-6);
        border-radius: var(--r-pill);
        background: var(--tohfa-divider);
        overflow: hidden;
      }
      .bar-fill {
        height: 100%;
        border-radius: inherit;
        background: var(--tohfa-amber);
      }
      .bar-fill.near-full {
        background: var(--err);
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
        <span class="material-symbols-outlined icon">warehouse</span>
      </span>
      <h1 class="page-title">{{ S.TITLE }}</h1>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="!canViewWarehouses" role="alert">{{ S.NO_PERMISSION }}</p>
    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">
      {{ S.LOAD_ERROR }}
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="load()">{{ S.RETRY }}</button>
    </p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
        <span class="tohfa-kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-value">{{ k.value }}</span>
          <span class="kpi-label">{{ k.label }}</span>
        </span>
      </li>
    </ul>

    <form class="filters" role="search" [attr.aria-label]="S.FILTERS_REGION">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="sl-search">{{ S.SEARCH_LABEL }}</label>
        <input
          id="sl-search"
          name="query"
          type="search"
          class="tohfa-input"
          [placeholder]="S.SEARCH_PLACEHOLDER"
          [ngModel]="filter().query"
          (ngModelChange)="patch({ query: $event })"
        />
      </div>
      <div class="field">
        <label class="field-label" for="sl-warehouse">{{ S.FILTER_WAREHOUSE }}</label>
        <select
          id="sl-warehouse"
          name="warehouseId"
          class="tohfa-input"
          [ngModel]="filter().warehouseId"
          (ngModelChange)="patch({ warehouseId: $event })"
        >
          <option *ngIf="selection.showAll" value="">{{ S.ALL_WAREHOUSES }}</option>
          <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="sl-type">{{ S.FILTER_TYPE }}</label>
        <select id="sl-type" name="type" class="tohfa-input" [ngModel]="filter().type" (ngModelChange)="setType($event)">
          <option value="">{{ S.ALL_TYPES }}</option>
          <option *ngFor="let t of types()" [value]="t">{{ t }}</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="sl-status">{{ S.FILTER_STATUS }}</label>
        <select id="sl-status" name="status" class="tohfa-input" [ngModel]="filter().status" (ngModelChange)="setStatus($event)">
          <option value="">{{ S.ALL_STATUS }}</option>
          <option *ngFor="let st of statuses" [value]="st">{{ S.STATUS[st] }}</option>
        </select>
      </div>
      <button type="button" class="tohfa-btn tohfa-btn-outline-amber clear" (click)="clear()">
        <span class="material-symbols-outlined icon" aria-hidden="true">refresh</span>{{ S.CLEAR }}
      </button>
    </form>

    <div class="groups">
      <section class="tohfa-card group" *ngFor="let g of groups(); trackBy: trackGroup" [attr.aria-labelledby]="'sl-g-' + g.warehouseId">
        <div class="group-head">
          <h2 class="group-title" [id]="'sl-g-' + g.warehouseId">
            <span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ g.name }}
          </h2>
          <button
            type="button"
            class="toggle"
            [attr.aria-expanded]="!isCollapsed(g.warehouseId)"
            [attr.aria-controls]="'sl-t-' + g.warehouseId"
            [attr.aria-label]="isCollapsed(g.warehouseId) ? S.expand(g.name) : S.collapse(g.name)"
            (click)="toggle(g.warehouseId)"
          >
            {{ S.locations(g.rows.length) }}
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ isCollapsed(g.warehouseId) ? 'expand_more' : 'expand_less' }}</span>
          </button>
        </div>
        <div [id]="'sl-t-' + g.warehouseId" *ngIf="!isCollapsed(g.warehouseId)">
          <tohfa-data-table
            [embedded]="true"
            [columns]="columns"
            [rows]="g.tableRows"
            [total]="g.rows.length"
            [pageSize]="g.rows.length"
          >
            <ng-template tohfaCell="sno" let-row><span class="sno">{{ row.sno }}</span></ng-template>
            <ng-template tohfaCell="name" let-row><span class="name">{{ row.name }}</span></ng-template>
            <ng-template tohfaCell="type" let-row>
              <span class="tohfa-badge tohfa-badge-sm tohfa-badge-info" *ngIf="loc(row).type; else noType">{{ loc(row).type }}</span>
              <ng-template #noType>{{ S.NOT_AVAILABLE }}</ng-template>
            </ng-template>
            <ng-template tohfaCell="stockItems" let-row><span class="strong">{{ S.stockItems(loc(row).stockItems) }}</span></ng-template>
            <ng-template tohfaCell="status" let-row>
              <span
                class="tohfa-badge tohfa-badge-sm"
                [class.tohfa-badge-success]="loc(row).status === 'OCCUPIED'"
                [class.tohfa-badge-danger]="loc(row).status === 'EMPTY'"
                [class.tohfa-badge-warning]="loc(row).status === 'INACTIVE'"
                >{{ S.STATUS[loc(row).status] }}</span
              >
            </ng-template>
            <ng-template tohfaCell="percent" let-row>
              <span class="util">
                <span class="util-text">{{ utilization(loc(row)) }}</span>
                <span class="bar" aria-hidden="true">
                  <span
                    class="bar-fill"
                    [class.near-full]="loc(row).nearFull"
                    [style.width.%]="bar(loc(row).percent)"
                    [attr.title]="loc(row).nearFull ? S.NEAR_FULL_HINT : null"
                  ></span>
                </span>
              </span>
            </ng-template>
          </tohfa-data-table>
        </div>
      </section>
      <p class="tohfa-card empty" *ngIf="groups().length === 0">{{ loading() ? S.LOADING : S.EMPTY }}</p>
    </div>
  `,
})
export class StorageLocationsComponent implements OnInit {
  private readonly service = inject(StorageLocationsService);
  private readonly route = inject(ActivatedRoute);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  // UI gating only; the API re-checks (BR-30). GET /warehouses needs warehouse.all.view; a Sub
  // Warehouse Admin holds warehouse.own.view and reads its own warehouse by id instead.
  readonly canViewWarehouses = this.rbac.canOpen({ permission: 'warehouse.all.view', orPermissions: ['warehouse.own.view'] });
  readonly types = computed(() => locationTypes(this.locations()));
  readonly statuses = STATUSES;

  readonly warehouses = signal<readonly StorageWarehouse[]>([]);
  readonly locations = signal<readonly StorageLocation[]>([]);
  readonly threshold = signal<number | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal(false);

  readonly selection = inject(ReadableWarehousesService).selection();
  readonly filter = signal<LocationFilter>({ ...EMPTY_LOCATION_FILTER });
  readonly collapsed = signal<ReadonlySet<string>>(new Set());

  readonly groups = computed(() =>
    groupLocations(this.warehouses(), filterLocations(this.locations(), this.filter()), this.threshold()).map((g) => ({
      ...g,
      tableRows: g.rows.map((r): Row => ({ ...r })),
    })),
  );

  readonly kpis = computed<Kpi[]>(() => {
    const s = locationSummary(this.warehouses(), this.locations());
    return [
      { icon: 'home', tone: 'amber', label: S.KPI_WAREHOUSES, value: S.count(s.warehouses) },
      { icon: 'stacks', tone: 'purple', label: S.KPI_LOCATIONS, value: S.count(s.locations) },
      { icon: 'check_circle', tone: 'ok', label: S.KPI_OCCUPIED, value: S.count(s.occupied) },
      { icon: 'inbox', tone: 'err', label: S.KPI_EMPTY, value: S.count(s.empty) },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'sno', header: S.COL_SNO },
    { key: 'name', header: S.COL_LOCATION },
    { key: 'type', header: S.COL_TYPE },
    { key: 'stockItems', header: S.COL_ITEMS },
    { key: 'status', header: S.COL_STATUS },
    { key: 'percent', header: S.COL_UTILIZATION },
  ];

  ngOnInit(): void {
    if (!this.canViewWarehouses) {
      this.loading.set(false);
      return;
    }
    this.load();
  }

  /** Loads (or retries) the locations; the error banner offers a retry. */
  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    this.service
      .load()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          this.warehouses.set(d.warehouses);
          this.locations.set(d.locations);
          this.threshold.set(d.thresholdPercent);
          this.loading.set(false);
          this.presetWarehouse();
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(true);
        },
      });
  }

  /** `?warehouse=<id>` presets the warehouse filter; an unknown id is ignored. */
  private presetWarehouse(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const id = params.get('warehouse') ?? '';
      const known = this.warehouses().some((w) => w.id === id);
      this.patch({ warehouseId: known ? id : this.defaultWarehouseId() });
    });
  }

  /** '' (all warehouses), or the first one read when the picker has no "All" option. */
  private defaultWarehouseId(): string {
    return this.selection.showAll ? '' : (this.warehouses()[0]?.id ?? '');
  }

  patch(p: Partial<Pick<LocationFilter, 'query' | 'warehouseId'>>): void {
    this.filter.update((f) => ({ ...f, ...p }));
  }

  setType(value: string): void {
    const type = this.types().find((t) => t === value) ?? '';
    this.filter.update((f) => ({ ...f, type }));
  }

  setStatus(value: string): void {
    const status = STATUSES.find((s) => s === value) ?? '';
    this.filter.update((f) => ({ ...f, status }));
  }

  clear(): void {
    this.filter.set({ ...EMPTY_LOCATION_FILTER, warehouseId: this.defaultWarehouseId() });
  }

  isCollapsed(warehouseId: string): boolean {
    return this.collapsed().has(warehouseId);
  }

  toggle(warehouseId: string): void {
    this.collapsed.update((set) => {
      const next = new Set(set);
      if (next.has(warehouseId)) next.delete(warehouseId);
      else next.add(warehouseId);
      return next;
    });
  }

  trackGroup(_: number, g: { warehouseId: string }): string {
    return g.warehouseId;
  }

  loc(row: Row): LocationRow {
    return row as unknown as LocationRow;
  }

  bar(p: number | null): number {
    return barWidthPercent(p);
  }

  utilization(r: LocationRow): string {
    const pct = r.percent === null ? S.NOT_AVAILABLE : S.percent(r.percent);
    return r.capacityGrams === null
      ? S.usedOnly(pct, formatKg(r.usedGrams))
      : S.utilization(pct, formatKg(r.usedGrams), formatKg(r.capacityGrams));
  }
}
