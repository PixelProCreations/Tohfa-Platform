/**
 * Inventory shell → Allocation tab (design "Stock Allocation"): Total Stock Split bar, one card per
 * channel with Allocated / Consumed / Reserved / Available, and the per-warehouse split table.
 * The page header ("Stock Allocation" + edit pencil) belongs to the shell.
 *
 * Data (docs/openapi.yaml only):
 * - Channel figures: `GET /admin/allocations` (`allocation.dashboard.view`), every page, summed in
 *   integer grams. Scope is server-side (BR-30); a Sub Warehouse Admin only receives its own rows.
 * - Percentages: `GET /admin/allocation-config` (default, and per warehouse; BR-148 / BR-166) when
 *   the caller holds `allocation.channel_percentage.set`. That read is Super Admin only, so every
 *   other role sees the split the stock actually received (share of allocated kg) and the label
 *   says so instead of "Values from config".
 *
 * HORECA and B2B are shown because the design shows them, but they are not `AllocationChannel`
 * values (BR-13, deferred): their cards and columns read "Deferred" / "—" rather than a number.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, forkJoin, of } from 'rxjs';
import { catchError, expand, map, reduce } from 'rxjs/operators';
import { RbacService } from '../../core/rbac.service';
import {
  DISPLAY_CHANNELS,
  channelTotals,
  derivedSplit,
  splitFromConfig,
  splitSegments,
  type ChannelSplit,
  type DisplayChannel,
} from './allocation-split.logic';
import { ALLOCATION_STRINGS as S } from './allocation.strings';
import { ALLOCATION_STYLES } from './allocation.styles';
import { formatKg } from './inventory-dashboard.logic';
import { AdminInventoryService, type AllocationItem, type Warehouse } from './inventory.service';

/** Allocation pages read for the dashboard (100 rows each); a cap, not a business threshold. */
const MAX_PAGES = 20;

/** Material Symbols per channel, as in the design. */
export const CHANNEL_ICONS: Readonly<Record<DisplayChannel, string>> = {
  ONLINE: 'desktop_windows',
  LIVE_MARKET: 'storefront',
  HORECA: 'restaurant',
  B2B: 'groups',
  RESERVE: 'inventory_2',
  BUFFER: 'layers',
};

interface WarehouseSplitRow {
  warehouse: Warehouse;
  split: ChannelSplit | null;
}

@Component({
  selector: 'tohfa-allocation-dashboard',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ALLOCATION_STYLES,
    `
      .stack { display: flex; flex-direction: column; gap: var(--space-14); }
      .channel-card {
        background: var(--tohfa-surface); border: var(--border-card);
        border-left: 3px solid var(--ch); border-radius: var(--r-card);
        padding: var(--space-14) var(--space-16);
      }
      .channel-head {
        display: flex; justify-content: space-between; align-items: center;
        margin-bottom: var(--space-12);
      }
      .channel-name {
        display: inline-flex; align-items: center; gap: var(--space-8);
        font-size: var(--fs-dense); font-weight: var(--fw-xbold);
        text-transform: uppercase; color: var(--tohfa-brown);
      }
      .channel-name .material-symbols-outlined { color: var(--ch); font-size: var(--icon-btn); }
      .tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--space-12); }
      .tile { background: var(--tohfa-page); border-radius: var(--r-sm); padding: var(--space-10) var(--space-12); }
      .tile-value { font-size: var(--fs-card); font-weight: var(--fw-xbold); }
      .tile-label { font-size: var(--fs-cap); color: var(--tohfa-slate); }
      @media (max-width: 900px) { .tiles { grid-template-columns: repeat(2, 1fr); } }
    `,
  ],
  template: `
    <div class="stack">
      <section aria-labelledby="split-title">
        <div class="bar-head">
          <h2 class="section-title" id="split-title">{{ S.TOTAL_SPLIT }}</h2>
          <span class="meta">{{ fromConfig() ? S.VALUES_FROM_CONFIG : S.VALUES_FROM_ALLOCATIONS }}</span>
        </div>
        <div class="split-bar" role="img" [attr.aria-label]="barLabel()">
          <span *ngFor="let seg of segments()" class="seg" [ngClass]="'ch-' + seg.key" [style.width.%]="seg.percent"></span>
        </div>
      </section>

      <article *ngFor="let c of channels" class="channel-card" [ngClass]="'ch-' + c.key">
        <div class="channel-head">
          <span class="channel-name">
            <span class="material-symbols-outlined" aria-hidden="true">{{ icons[c.key] }}</span>
            {{ S.channel(c.key) }}
          </span>
          <span *ngIf="c.apiChannel; else deferredBadge" class="pct">{{ percentText(c.key) }}</span>
          <ng-template #deferredBadge><span class="pct muted" [attr.title]="S.DEFERRED_HINT">{{ S.DEFERRED }}</span></ng-template>
        </div>
        <div class="tiles">
          <div class="tile">
            <div class="tile-value">{{ qty(c.key, 'allocatedGrams') }}</div>
            <div class="tile-label">{{ S.ALLOCATED }}</div>
          </div>
          <div class="tile">
            <div class="tile-value">{{ qty(c.key, 'consumedGrams') }}</div>
            <div class="tile-label">{{ S.CONSUMED }}</div>
          </div>
          <div class="tile">
            <div class="tile-value">{{ qty(c.key, 'reservedGrams') }}</div>
            <div class="tile-label">{{ S.RESERVED }}</div>
          </div>
          <div class="tile">
            <div class="tile-value">{{ qty(c.key, 'availableGrams') }}</div>
            <div class="tile-label">{{ S.AVAILABLE }}</div>
          </div>
        </div>
      </article>

      <section aria-labelledby="wh-title" class="stack">
        <h2 class="section-title" id="wh-title">{{ S.WAREHOUSE_ALLOCATION }}</h2>
        <div class="table-card">
          <table>
            <thead>
              <tr>
                <th scope="col">{{ S.WAREHOUSE }}</th>
                <th scope="col" *ngFor="let c of channels">{{ S.channel(c.key) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let row of warehouseRows()">
                <td>
                  <span class="wh-cell">
                    <span class="material-symbols-outlined" aria-hidden="true">location_on</span>{{ row.warehouse.name }}
                  </span>
                </td>
                <td *ngFor="let c of channels" class="strong">
                  <span *ngIf="c.apiChannel && row.split; else dash">{{ S.percent(row.split[c.key]) }}</span>
                  <ng-template #dash><span class="muted">{{ S.NO_SPLIT }}</span></ng-template>
                </td>
              </tr>
              <tr *ngIf="warehouseRows().length === 0">
                <td [attr.colspan]="channels.length + 1" class="empty">{{ S.NO_WAREHOUSES }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
})
export class AllocationDashboardComponent implements OnInit {
  private readonly inventory = inject(AdminInventoryService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly channels = DISPLAY_CHANNELS;
  readonly icons = CHANNEL_ICONS;

  private readonly allocations = signal<AllocationItem[]>([]);
  private readonly warehouses = signal<Warehouse[]>([]);
  private readonly defaultConfig = signal<ChannelSplit | null>(null);
  private readonly warehouseConfigs = signal<ReadonlyMap<string, ChannelSplit>>(new Map());

  /** Super Admin reads the configured split; others see the split of what was allocated. */
  readonly fromConfig = signal(false);

  readonly totals = computed(() => channelTotals(this.allocations()));
  readonly split = computed<ChannelSplit | null>(() =>
    this.fromConfig() ? this.defaultConfig() : derivedSplit(this.allocations()),
  );
  readonly segments = computed(() => {
    const s = this.split();
    return s ? splitSegments(s) : [];
  });
  readonly barLabel = computed(() =>
    this.segments()
      .map((seg) => `${S.channel(seg.key)} ${S.percent(seg.percent)}`)
      .join(', '),
  );
  readonly warehouseRows = computed<WarehouseSplitRow[]>(() => {
    const configs = this.warehouseConfigs();
    const allocations = this.allocations();
    return this.warehouses().map((warehouse) => ({
      warehouse,
      split: this.fromConfig()
        ? (configs.get(warehouse.id) ?? null)
        : derivedSplit(allocations.filter((a) => a.warehouseId === warehouse.id)),
    }));
  });

  ngOnInit(): void {
    this.fromConfig.set(this.rbac.can('allocation.channel_percentage.set'));

    this.inventory
      .listAllocations({ limit: 100 })
      .pipe(
        expand((res, i) =>
          res.page.hasMore && res.page.nextCursor && i + 1 < MAX_PAGES
            ? this.inventory.listAllocations({ limit: 100, cursor: res.page.nextCursor })
            : EMPTY,
        ),
        reduce<{ items: AllocationItem[] }, AllocationItem[]>((acc, res) => acc.concat(res.items), []),
        catchError(() => of<AllocationItem[]>([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((items) => this.allocations.set(items));

    this.inventory
      .listWarehouses()
      .pipe(
        map((res) => res.items),
        catchError(() => of<Warehouse[]>([])),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((items) => {
        this.warehouses.set(items);
        if (this.fromConfig()) this.loadConfigs(items);
      });
  }

  private loadConfigs(warehouses: Warehouse[]): void {
    this.inventory
      .getAllocationConfig()
      .pipe(catchError(() => of(null)), takeUntilDestroyed(this.destroyRef))
      .subscribe((cfg) => this.defaultConfig.set(cfg ? splitFromConfig(cfg) : null));

    if (warehouses.length === 0) return;
    forkJoin(
      warehouses.map((w) =>
        this.inventory.getAllocationConfig({ warehouseId: w.id }).pipe(
          map((cfg) => [w.id, splitFromConfig(cfg)] as const),
          catchError(() => of(null)),
        ),
      ),
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((pairs) => {
        const m = new Map<string, ChannelSplit>();
        for (const p of pairs) if (p) m.set(p[0], p[1]);
        this.warehouseConfigs.set(m);
      });
  }

  percentText(channel: DisplayChannel): string {
    const s = this.split();
    return s ? S.percent(s[channel]) : S.NO_SPLIT;
  }

  qty(channel: DisplayChannel, field: 'allocatedGrams' | 'consumedGrams' | 'reservedGrams' | 'availableGrams'): string {
    if (DISPLAY_CHANNELS.find((c) => c.key === channel)?.apiChannel === null) return S.NO_SPLIT;
    return S.kg(formatKg(this.totals()[channel][field]));
  }
}
