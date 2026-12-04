/**
 * Storage Information (route `/warehouses/:id/storage`, design "Storage Information").
 *
 * Reached from the Warehouse Profile's section tiles. Guarded by the storage-location list's own
 * `inventory.batch.view` (a Sub Warehouse Admin reads only its own warehouse, BR-30 / BR-79).
 *
 * DATA IS MOCKED (warehouse-view.mock.ts via WarehouseViewService), by request, with the design's
 * values. The service keeps the real calls' signatures:
 * - Storage Capacity card: `capacity()` (GET /warehouses/{id}/capacity, BR-66). The bar turns to the
 *   near-full colour at the configured `thresholdPercent` (BR-131), never a constant.
 * - Table: `storageLocations()` (GET /warehouses/{id}/storage-locations, BR-79 / BR-125). Occupancy
 *   is the location's sub-tree usage; utilization and available capacity are integer-gram maths.
 * - KPI tiles: `storageSummary()`. The design lists two of its eight locations, so the mock serves
 *   the design's tiles; live, it is `storageSummary(toStorageRows(<every location>))`.
 * Filters are a convenience only; the API scopes the rows.
 *
 * Row "View": no storage-location detail screen exists, so it renders disabled with the reason;
 * the kebab has no defined actions and is disabled too.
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
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
} from '../../shared/data-table/data-table.component';
import {
  filterStorageRows,
  formatPercentOne,
  toStorageRows,
  type StorageStatusFilter,
  type StorageSummary,
} from './warehouse-view.logic';
import { WarehouseViewService, type StorageLocation } from './warehouse-view.service';
import { WAREHOUSE_VIEW_STRINGS as S } from './warehouse-view.strings';
import { WAREHOUSE_VIEW_STYLES } from './warehouse-view.styles';
import {
  barWidth,
  formatKg,
  pageRange,
  paginate,
  parseKgToGrams,
  utilizationTone,
} from './warehouses-list.logic';
import type { WarehouseCapacityItem } from './warehouses.service';

const PAGE_SIZE = 10;

interface Kpi {
  key: string;
  icon: string;
  label: string;
  value: number;
  tone: 'amber' | 'ok' | 'err' | 'warn';
}

@Component({
  selector: 'tohfa-warehouse-storage',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_VIEW_STYLES,
    `
      .cap-card {
        padding: var(--space-16) var(--space-18);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }
      .cap-title {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        margin: 0 0 var(--space-16);
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }
      .cap-used {
        display: flex;
        justify-content: space-between;
        margin-bottom: var(--space-6);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .cap-pct {
        color: var(--tohfa-amber-active);
      }
      .cap-pct.near {
        color: var(--warn);
      }
      .cap-figures {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: var(--space-12);
        margin: var(--space-16) 0 0;
      }
      .cap-figures dt {
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
      }
      .cap-figures dd {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .code-badge {
        font-family: var(--tohfa-font-mono);
      }
      .occupancy {
        color: var(--info);
        font-weight: var(--fw-semi);
      }
      .util {
        color: var(--tohfa-amber-active);
        font-weight: var(--fw-bold);
      }
      .negative {
        color: var(--err);
        font-weight: var(--fw-bold);
      }
    `,
  ],
  template: `
    <a class="back" [routerLink]="['/warehouses', id]">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_PROFILE }}
    </a>

    <header class="page-head">
      <div class="head-title">
        <span class="head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">home</span>
        </span>
        <div>
          <h1 class="page-title">{{ S.STORAGE_TITLE }}</h1>
          <p class="page-subtitle">{{ S.STORAGE_SUBTITLE }}</p>
        </div>
      </div>
      <a *ngIf="canManage" class="tohfa-btn tohfa-btn-primary" [routerLink]="editLink">
        <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.EDIT }}
      </a>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.STORAGE_ERROR }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li *ngFor="let k of kpis()" class="kpi" [ngClass]="'tone-' + k.tone">
        <span class="kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">{{ k.icon }}</span></span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value">{{ k.value }}</span>
        </span>
      </li>
    </ul>

    <section class="cap-card">
      <h2 class="cap-title">
        <span class="row-chip" aria-hidden="true"><span class="material-symbols-outlined icon">stacks</span></span>
        {{ S.CAPACITY_CARD }}
      </h2>
      <ng-container *ngIf="capacity() as c">
        <ng-container *ngIf="c.utilizationPercent !== null; else noCap">
          <div class="cap-used">
            <span>{{ S.CAPACITY_USED }}</span>
            <span class="cap-pct" [class.near]="capTone() === 'near'" [attr.title]="capTone() === 'near' ? S.NEAR_FULL : null">
              {{ S.percent(pctOne(c.utilizationPercent)) }}
            </span>
          </div>
          <div
            class="bar"
            [class.near]="capTone() === 'near'"
            role="img"
            [attr.aria-label]="S.capacityBar(pctOne(c.utilizationPercent))"
          >
            <span class="bar-fill" [style.width.%]="bar(c.utilizationPercent)"></span>
          </div>
        </ng-container>
        <ng-template #noCap><p class="empty">{{ S.CAPACITY_NOT_SET }}</p></ng-template>
        <dl class="cap-figures">
          <div><dt>{{ S.TOTAL_CAPACITY }}</dt><dd>{{ kgText(c.capacityKg) }}</dd></div>
          <div><dt>{{ S.CURRENT_OCCUPANCY }}</dt><dd>{{ kgText(c.usedKg) }}</dd></div>
          <div><dt>{{ S.AVAILABLE_CAPACITY }}</dt><dd>{{ kgText(c.availableKg) }}</dd></div>
        </dl>
      </ng-container>
    </section>

    <div class="toolbar">
      <div role="group" class="toolbar" [attr.aria-label]="S.FILTER_REGION">
        <button
          *ngFor="let f of statusFilters"
          type="button"
          class="pill"
          [class.selected]="status() === f.value"
          [attr.aria-pressed]="status() === f.value"
          (click)="status.set(f.value); page.set(1)"
        >
          {{ f.label }}
        </button>
      </div>
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="loc-search">{{ S.SEARCH_LABEL }}</label>
        <input
          id="loc-search"
          type="search"
          class="tohfa-input"
          [placeholder]="S.SEARCH_PLACEHOLDER"
          [ngModel]="query()"
          (ngModelChange)="query.set($event); page.set(1)"
        />
      </div>
    </div>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [rows]="pageRows()"
      [total]="filtered().length"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [emptyMessage]="loading() ? S.STORAGE_LOADING : S.STORAGE_EMPTY"
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="name" let-row>
        <span class="name-cell" [style.padding-left]="indent(row.level)">
          <span class="row-chip" aria-hidden="true"><span class="material-symbols-outlined icon">home</span></span>
          <span>
            <span class="strong">{{ row.name }}</span>
            <span class="sub" *ngIf="row.locationType">{{ row.locationType }}</span>
          </span>
        </span>
      </ng-template>
      <ng-template tohfaCell="code" let-row>
        <span class="tohfa-badge tohfa-badge-sm tohfa-badge-neutral code-badge">{{ row.code }}</span>
      </ng-template>
      <ng-template tohfaCell="isActive" let-row>
        <span class="tohfa-badge tohfa-badge-sm status" [ngClass]="row.isActive ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
          {{ row.isActive ? S.ACTIVE : S.INACTIVE }}
        </span>
      </ng-template>
      <ng-template tohfaCell="capacityGrams" let-row>
        <span [ngClass]="row.capacityGrams === null ? 'muted' : 'strong'">{{ grams(row.capacityGrams) }}</span>
      </ng-template>
      <ng-template tohfaCell="usedGrams" let-row>
        <span class="occupancy">{{ grams(row.usedGrams) }}</span>
      </ng-template>
      <ng-template tohfaCell="availableGrams" let-row>
        <span [ngClass]="row.availableGrams === null ? 'muted' : isNegative(row.availableGrams) ? 'negative' : 'strong'">
          {{ grams(row.availableGrams) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="utilization" let-row>
        <span [ngClass]="row.utilization === null ? 'muted' : 'util'">{{ pct(row.utilization) }}</span>
      </ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions">
          <button
            type="button"
            class="tohfa-btn tohfa-btn-outline-amber"
            disabled
            [title]="S.LOCATION_VIEW_UNAVAILABLE"
            [attr.aria-label]="S.viewLocation(asText(row.name))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW }}
          </button>
          <a
            *ngIf="canManage"
            class="tohfa-btn tohfa-btn-outline-amber"
            [routerLink]="editLink"
            [attr.aria-label]="S.editLocation(asText(row.name))"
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
export class WarehouseStorageComponent implements OnInit {
  private readonly service = inject(WarehouseViewService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  readonly editLink = ['/warehouses', this.id, 'edit', 'storage'];

  // UI gating only; every call is re-checked by the API's requirePermission.
  /** POST / PATCH storage-locations' code: the Edit buttons lead to the storage edit screen. */
  readonly canManage = this.rbac.canMutate('warehouse.storage_location.manage');

  readonly statusFilters: readonly { value: StorageStatusFilter; label: string }[] = [
    { value: 'ALL', label: S.FILTER_ALL },
    { value: 'ACTIVE', label: S.ACTIVE },
    { value: 'INACTIVE', label: S.INACTIVE },
  ];

  readonly columns: readonly Column[] = [
    { key: 'name', header: S.COL_LOCATION },
    { key: 'code', header: S.COL_CODE },
    { key: 'isActive', header: S.COL_STATUS },
    { key: 'capacityGrams', header: S.COL_TOTAL },
    { key: 'usedGrams', header: S.COL_OCCUPANCY },
    { key: 'availableGrams', header: S.COL_AVAILABLE },
    { key: 'utilization', header: S.COL_UTILIZATION },
    { key: 'id', header: S.COL_ACTIONS },
  ];

  readonly locations = signal<StorageLocation[]>([]);
  readonly summary = signal<StorageSummary>({ total: 0, active: 0, occupied: 0, available: 0 });
  readonly capacity = signal<WarehouseCapacityItem | null>(null);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  readonly status = signal<StorageStatusFilter>('ALL');
  readonly query = signal('');
  readonly page = signal(1);

  readonly rows = computed(() => toStorageRows(this.locations()));
  readonly filtered = computed(() => filterStorageRows(this.rows(), { status: this.status(), query: this.query() }));
  readonly pageRows = computed(() => paginate(this.filtered(), this.page(), PAGE_SIZE));

  readonly kpis = computed((): Kpi[] => {
    const s = this.summary();
    return [
      { key: 'total', icon: 'inventory_2', label: S.KPI_LOCATIONS, value: s.total, tone: 'amber' },
      { key: 'active', icon: 'location_on', label: S.KPI_ACTIVE, value: s.active, tone: 'ok' },
      { key: 'occupied', icon: 'stacks', label: S.KPI_OCCUPIED, value: s.occupied, tone: 'err' },
      { key: 'available', icon: 'inventory', label: S.KPI_AVAILABLE, value: s.available, tone: 'warn' },
    ];
  });

  readonly capTone = computed(() => {
    const c = this.capacity();
    return c ? utilizationTone(c.utilizationPercent, c.thresholdPercent) : 'none';
  });

  readonly footer = computed(() => {
    const total = this.filtered().length;
    const { first, last } = pageRange(total, this.page(), PAGE_SIZE);
    return S.storageFooter(first, last, total);
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({
      locations: this.service.storageLocations(this.id),
      summary: this.service.storageSummary(this.id),
      capacity: this.service.capacity(this.id),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ locations, summary, capacity }) => {
          this.locations.set(locations.items);
          this.summary.set(summary);
          this.capacity.set(capacity);
          this.loading.set(false);
        },
        error: () => {
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  // The shared table hands templates `Row` (values typed `unknown`); these narrow them back.

  grams(value: unknown): string {
    return typeof value === 'number' ? S.kg(formatKg(value)) : S.DASH;
  }

  kgText(value: string | null): string {
    const g = parseKgToGrams(value);
    return g === null ? S.DASH : S.kg(formatKg(g));
  }

  pct(value: unknown): string {
    return typeof value === 'number' ? S.percent(formatPercentOne(value)) : S.DASH;
  }

  pctOne(value: number): string {
    return formatPercentOne(value);
  }

  bar(value: number | null): number {
    return barWidth(value);
  }

  isNegative(value: unknown): boolean {
    return typeof value === 'number' && value < 0;
  }

  /** Child locations (BR-125) are indented one step per tree level. */
  indent(level: unknown): string {
    const n = typeof level === 'number' ? level : 0;
    return `calc(var(--space-16) * ${n})`;
  }

  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }
}
