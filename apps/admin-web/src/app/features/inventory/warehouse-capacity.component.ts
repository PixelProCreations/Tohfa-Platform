/**
 * Inventory & Warehouse → Warehouse Capacity: storage utilization across all warehouses, storage
 * areas and locations (BR-66: capacity figures are derived from used / capacity, never stored).
 *
 * DATA IS MOCK for now, served by `WarehouseCapacityService` (see that file for the real
 * docs/openapi.yaml endpoints and the spec gaps). Percentages and sums are computed by
 * warehouse-capacity.logic.ts; bars at or above the BR-131 threshold are drawn in the error tone.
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
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { formatKg } from './inventory-dashboard.logic';
import {
  barWidthPercent,
  capacitySummary,
  toAreaRows,
  toBreakdownRows,
  toComparisonRows,
  type AreaRow,
  type BreakdownRow,
  type CapacityArea,
  type ComparisonRow,
  type SectionCell,
  type StorageKind,
  type WarehouseCapacity,
} from './warehouse-capacity.logic';
import { WarehouseCapacityService } from './warehouse-capacity.service';
import { WAREHOUSE_CAPACITY_STRINGS as S } from './warehouse-capacity.strings';

const LOCATIONS_ROUTE = '/inventory/storage-locations';

/** Material Symbols drawn for each storage kind on the side cards. */
const KIND_ICON: Readonly<Record<StorageKind, string>> = { COLD: 'ac_unit', DRY: 'inventory_2' };

interface Kpi {
  icon: string;
  tone: 'amber' | 'warn' | 'ok';
  label: string;
  value: string;
  /** Smaller figure after the value (`8,500 kg`); '' for none. */
  sub: string;
  valueTone: 'plain' | 'ok';
}

@Component({
  selector: 'tohfa-warehouse-capacity',
  standalone: true,
  imports: [CommonModule, RouterLink, DataTableComponent, DataTableCellDirective],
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
      .tone-warn {
        background: var(--warn-bg);
        color: var(--warn);
      }
      .tone-ok {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .kpi-label {
        display: block;
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .kpi-value {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
        line-height: 1.1;
      }
      .kpi-value.ok {
        color: var(--ok);
      }
      .kpi-sub {
        margin-left: var(--space-4);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }

      /* ---------- Cards ---------- */
      .card {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
        min-width: 0;
      }
      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
      }
      .card-title {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        font-size: var(--fs-section);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .card-title .icon {
        color: var(--tohfa-amber);
      }
      .view-link {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-amber);
      }
      .view-link:hover {
        color: var(--tohfa-brown);
        text-decoration: none;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-16);
      }

      /* ---------- Table cells ---------- */
      .sno,
      .strong {
        font-weight: var(--fw-bold);
      }
      .warehouse {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        font-weight: var(--fw-bold);
      }
      .warehouse .icon {
        color: var(--tohfa-amber);
        font-size: var(--icon-row-action);
      }
      .util {
        display: flex;
        align-items: center;
        gap: var(--space-14);
        min-width: calc(var(--space-32) * 7);
      }
      .util-pct {
        flex: none;
        min-width: var(--space-32);
        font-weight: var(--fw-bold);
      }
      .bar {
        flex: 1;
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
      .row-btn {
        min-height: 0;
        padding: var(--space-6) var(--space-12);
      }
      .row-btn .icon {
        font-size: var(--icon-row-action);
      }

      /* ---------- Area / location lines ---------- */
      .lines {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .line {
        display: grid;
        grid-template-columns: minmax(0, 1.2fr) auto minmax(0, 2.4fr) auto;
        align-items: center;
        gap: var(--space-14);
        font-size: var(--fs-dense);
      }
      .line-label {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        font-weight: var(--fw-bold);
      }
      .line-label .icon {
        flex: none;
        color: var(--tohfa-brown);
        font-size: var(--icon-row-action);
      }
      .line-pct {
        font-weight: var(--fw-bold);
      }
      .line-kg {
        font-size: var(--fs-badge);
        color: var(--tohfa-slate);
        white-space: nowrap;
      }

      @media (max-width: 1200px) {
        .kpis {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .pair {
          grid-template-columns: minmax(0, 1fr);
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
        <span class="material-symbols-outlined icon">home</span>
      </span>
      <h1 class="page-title">{{ S.TITLE }}</h1>
    </header>

    <p class="tohfa-banner tohfa-banner-warning" *ngIf="loadError()" role="alert">{{ S.LOAD_ERROR }}</p>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpis()">
        <span class="tohfa-kpi-chip" [ngClass]="'tone-' + k.tone" aria-hidden="true">
          <span class="material-symbols-outlined icon">{{ k.icon }}</span>
        </span>
        <span>
          <span class="kpi-label">{{ k.label }}</span>
          <span class="kpi-value" [class.ok]="k.valueTone === 'ok'"
            >{{ k.value }}<span class="kpi-sub" *ngIf="k.sub">{{ k.sub }}</span></span
          >
        </span>
      </li>
    </ul>

    <section class="tohfa-card card" aria-labelledby="wc-comparison">
      <h2 class="card-title" id="wc-comparison">
        <span class="material-symbols-outlined icon" aria-hidden="true">bar_chart</span>{{ S.COMPARISON_TITLE }}
      </h2>
      <tohfa-data-table
        [embedded]="true"
        [columns]="comparisonColumns"
        [rows]="comparisonRows()"
        [total]="comparisonRows().length"
        [pageSize]="pageSize(comparisonRows().length)"
        [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
      >
        <ng-template tohfaCell="sno" let-row><span class="sno">{{ row.sno }}</span></ng-template>
        <ng-template tohfaCell="name" let-row>
          <span class="warehouse">
            <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ row.name }}
          </span>
        </ng-template>
        <ng-template tohfaCell="percent" let-row>
          <span class="util">
            <span class="util-pct">{{ pct(cmp(row).percent) }}</span>
            <span class="bar" aria-hidden="true">
              <span
                class="bar-fill"
                [class.near-full]="cmp(row).nearFull"
                [style.width.%]="bar(cmp(row).percent)"
                [attr.title]="cmp(row).nearFull ? S.NEAR_FULL_HINT : null"
              ></span>
            </span>
          </span>
        </ng-template>
        <ng-template tohfaCell="usedGrams" let-row><span class="strong">{{ kg(row.usedGrams) }}</span></ng-template>
        <ng-template tohfaCell="availableGrams" let-row><span class="strong">{{ kg(row.availableGrams) }}</span></ng-template>
        <ng-template tohfaCell="capacityGrams" let-row><span class="strong">{{ kg(row.capacityGrams) }}</span></ng-template>
      </tohfa-data-table>
    </section>

    <div class="pair">
      <ng-container *ngTemplateOutlet="areaCard; context: { id: 'wc-areas', title: S.AREA_TITLE, icon: 'ac_unit', lines: areaRows(), viewLabel: S.VIEW_AREAS_LABEL }"></ng-container>
      <ng-container *ngTemplateOutlet="areaCard; context: { id: 'wc-locations', title: S.LOCATION_TITLE, icon: 'location_on', lines: locationRows(), viewLabel: S.VIEW_LOCATIONS_LABEL }"></ng-container>
    </div>

    <ng-template #areaCard let-id="id" let-title="title" let-icon="icon" let-lines="lines" let-viewLabel="viewLabel">
      <section class="tohfa-card card" [attr.aria-labelledby]="id">
        <div class="card-head">
          <h2 class="card-title" [id]="id">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ icon }}</span>{{ title }}
          </h2>
          <a *ngIf="canViewLocations" [routerLink]="locationsRoute" class="view-link" [attr.aria-label]="viewLabel">
            {{ S.VIEW }}<span class="material-symbols-outlined icon" aria-hidden="true">arrow_forward</span>
          </a>
        </div>
        <ul class="lines">
          <li class="line" *ngFor="let a of asAreas(lines)">
            <span class="line-label">
              <span class="material-symbols-outlined icon" aria-hidden="true">{{ kindIcon[a.kind] }}</span>{{ a.label }}
            </span>
            <span class="line-pct">{{ pct(a.percent) }}</span>
            <span class="bar" aria-hidden="true">
              <span
                class="bar-fill"
                [class.near-full]="a.nearFull"
                [style.width.%]="bar(a.percent)"
                [attr.title]="a.nearFull ? S.NEAR_FULL_HINT : null"
              ></span>
            </span>
            <span class="line-kg">{{ S.ofKg(fmt(a.usedGrams), fmt(a.capacityGrams)) }}</span>
          </li>
        </ul>
      </section>
    </ng-template>

    <section class="tohfa-card card" aria-labelledby="wc-breakdown">
      <h2 class="card-title" id="wc-breakdown">
        <span class="material-symbols-outlined icon" aria-hidden="true">home</span>{{ S.BREAKDOWN_TITLE }}
      </h2>
      <tohfa-data-table
        [embedded]="true"
        [columns]="breakdownColumns"
        [rows]="breakdownRows()"
        [total]="breakdownRows().length"
        [pageSize]="pageSize(breakdownRows().length)"
        [emptyMessage]="loading() ? S.LOADING : S.EMPTY"
      >
        <ng-template tohfaCell="sno" let-row><span class="sno">{{ row.sno }}</span></ng-template>
        <ng-template tohfaCell="name" let-row>
          <span class="warehouse">
            <span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ row.name }}
          </span>
        </ng-template>
        <ng-template tohfaCell="cold" let-row>
          <span class="tohfa-badge tohfa-badge-info">{{ section(brk(row).cold) }}</span>
        </ng-template>
        <ng-template tohfaCell="dry" let-row>
          <span class="tohfa-badge tohfa-badge-warning">{{ section(brk(row).dry) }}</span>
        </ng-template>
        <ng-template tohfaCell="percent" let-row>
          <span class="tohfa-badge tohfa-badge-amber-tint">{{ pct(brk(row).percent) }}</span>
        </ng-template>
        <ng-template tohfaCell="availableGrams" let-row><span class="strong">{{ kg(row.availableGrams) }}</span></ng-template>
        <ng-template tohfaCell="status" let-row>
          <span
            class="tohfa-badge"
            [class.tohfa-badge-success]="brk(row).status === 'OPERATIONAL'"
            [class.tohfa-badge-warning]="brk(row).status !== 'OPERATIONAL'"
            >{{ S.STATUS[brk(row).status] }}</span
          >
        </ng-template>
        <ng-template tohfaCell="id" let-row>
          <a
            [routerLink]="locationsRoute"
            [queryParams]="{ warehouse: brk(row).id }"
            class="tohfa-btn tohfa-btn-outline-amber row-btn"
            [attr.aria-label]="S.viewDetailsLabel(brk(row).name)"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.VIEW_DETAILS }}
          </a>
        </ng-template>
      </tohfa-data-table>
    </section>
  `,
})
export class WarehouseCapacityComponent implements OnInit {
  private readonly service = inject(WarehouseCapacityService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly kindIcon = KIND_ICON;
  readonly locationsRoute = LOCATIONS_ROUTE;
  // UI gating only; the route guard and the API re-check (inventory.batch.view, BR-125).
  readonly canViewLocations = this.rbac.can('inventory.batch.view');

  readonly warehouses = signal<readonly WarehouseCapacity[]>([]);
  readonly areas = signal<readonly CapacityArea[]>([]);
  readonly locations = signal<readonly CapacityArea[]>([]);
  readonly threshold = signal<number | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal(false);

  readonly summary = computed(() => capacitySummary(this.warehouses()));
  readonly comparisonRows = computed<Row[]>(() => toComparisonRows(this.warehouses(), this.threshold()).map((r) => ({ ...r })));
  readonly breakdownRows = computed<Row[]>(() => toBreakdownRows(this.warehouses()).map((r) => ({ ...r })));
  readonly areaRows = computed(() => toAreaRows(this.areas(), this.threshold()));
  readonly locationRows = computed(() => toAreaRows(this.locations(), this.threshold()));

  readonly comparisonColumns: readonly Column[] = [
    { key: 'sno', header: S.COL_SNO },
    { key: 'name', header: S.COL_WAREHOUSE },
    { key: 'percent', header: S.COL_UTILIZATION },
    { key: 'usedGrams', header: S.COL_OCCUPIED },
    { key: 'availableGrams', header: S.COL_AVAILABLE },
    { key: 'capacityGrams', header: S.COL_TOTAL },
  ];

  readonly breakdownColumns: readonly Column[] = [
    { key: 'sno', header: S.COL_SNO },
    { key: 'name', header: S.COL_WAREHOUSE },
    { key: 'cold', header: S.COL_COLD },
    { key: 'dry', header: S.COL_DRY },
    { key: 'percent', header: S.COL_TOTAL_UTILIZATION },
    { key: 'availableGrams', header: S.COL_AVAILABLE },
    { key: 'status', header: S.COL_STATUS },
    ...(this.canViewLocations ? [{ key: 'id', header: S.COL_ACTIONS }] : []),
  ];

  readonly kpis = computed<Kpi[]>(() => {
    const s = this.summary();
    const empty = this.warehouses().length === 0;
    return [
      { icon: 'stacks', tone: 'amber', label: S.KPI_TOTAL, value: empty ? S.NOT_AVAILABLE : this.kg(s.capacityGrams), sub: '', valueTone: 'plain' },
      { icon: 'data_usage', tone: 'warn', label: S.KPI_OCCUPIED, value: this.pct(s.occupiedPercent), sub: empty ? '' : this.kg(s.usedGrams), valueTone: 'plain' },
      { icon: 'crop_free', tone: 'ok', label: S.KPI_AVAILABLE, value: this.pct(s.availablePercent), sub: empty ? '' : this.kg(s.availableGrams), valueTone: 'plain' },
      {
        icon: 'check_circle',
        tone: 'ok',
        label: S.KPI_STATUS,
        value: empty ? S.NOT_AVAILABLE : s.allOperational ? S.STATUS.OPERATIONAL : S.STATUS_ATTENTION,
        sub: '',
        valueTone: s.allOperational ? 'ok' : 'plain',
      },
    ];
  });

  ngOnInit(): void {
    forkJoin({
      warehouses: this.service.listWarehouses(),
      threshold: this.service.getThresholdPercent(),
      areas: this.service.listStorageAreas(),
      locations: this.service.listLocations(),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (d) => {
          this.warehouses.set(d.warehouses);
          this.threshold.set(d.threshold);
          this.areas.set(d.areas);
          this.locations.set(d.locations);
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(true);
        },
      });
  }

  /** Every row on one page: these tables never page (four warehouses, BR-23). */
  pageSize(rows: number): number {
    return Math.max(1, rows);
  }

  cmp(row: Row): ComparisonRow {
    return row as unknown as ComparisonRow;
  }

  brk(row: Row): BreakdownRow {
    return row as unknown as BreakdownRow;
  }

  asAreas(lines: unknown): readonly AreaRow[] {
    return Array.isArray(lines) ? (lines as AreaRow[]) : [];
  }

  pct(p: number | null): string {
    return p === null ? S.NOT_AVAILABLE : S.percent(p);
  }

  bar(p: number | null): number {
    return barWidthPercent(p);
  }

  fmt(grams: number): string {
    return formatKg(grams);
  }

  kg(grams: unknown): string {
    return typeof grams === 'number' ? S.kg(formatKg(grams)) : S.NOT_AVAILABLE;
  }

  section(cell: SectionCell | null): string {
    return cell === null ? S.NOT_AVAILABLE : S.section(formatKg(cell.capacityGrams), this.pct(cell.percent));
  }
}
