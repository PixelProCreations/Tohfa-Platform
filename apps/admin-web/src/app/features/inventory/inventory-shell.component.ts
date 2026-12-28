/**
 * Inventory → Stock | Ledger | Allocation | Verify, reached from the Inventory dashboard quick link
 * "Stock Ledger, Batches & Verify" (`/inventory/stock`) and from the Reserve & Allocation nav item
 * (`/allocations`, which opens the Allocation tab via route data).
 *
 * The active tab is mirrored into `?tab=` so other screens can link straight to a tab (Set Channel
 * Split → Allocation, Physical Count → Ledger). Each tab is shown only to holders of the permission
 * its endpoint requires (docs/openapi.yaml `x-permission`); the API refuses independently.
 *
 * - Stock (design 25): `tohfa-stock-list-tab` (`inventory.batch.view`). KPI tiles, Export and Add
 *   Stock sit above the tab row; Add Stock opens Goods Receipts and needs
 *   `inventory.goods_receipt.record`.
 * - Ledger (design 26): `tohfa-stock-ledger-tab` (`inventory.stock_ledger.view_own` / `view_all`).
 * - Allocation: `tohfa-allocation-dashboard` (`allocation.dashboard.view`). The edit pencil opens
 *   Set Channel Split and is shown only with `allocation.channel_percentage.set` (BR-12: Super
 *   Admin only).
 * - Verify (design 27): `tohfa-stock-verify-tab` (`inventory.stock_verification.perform` — the spec
 *   has no separate view code).
 *
 * Ledger and Verify share the warehouse chip select drawn above the tab row; it opens on every
 * warehouse, or on a Sub Warehouse Admin's own. `?batchId=` narrows the Ledger tab to one batch, and
 * `?verificationId=` shows that count's Variance Review (mobile M3S12) in the Verify tab.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ViewChild, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { AllocationDashboardComponent } from './allocation-dashboard.component';
import { ALLOCATION_STRINGS as A } from './allocation.strings';
import { ALLOCATION_STYLES } from './allocation.styles';
import { ReadableWarehousesService } from './readable-warehouses.service';
import { StockLedgerTabComponent } from './stock-ledger-tab.component';
import { StockListTabComponent } from './stock-list-tab.component';
import { parseWarehouseParam, resolveWarehouseParam, type StockKpis, type StockWarehouse } from './stock-tabs.logic';
import { StockTabsService } from './stock-tabs.service';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { StockVarianceReviewComponent } from './stock-variance-review.component';
import { StockVerifyTabComponent } from './stock-verify-tab.component';

export type InventoryTab = 'stock' | 'ledger' | 'allocation' | 'verify';

interface TabDef {
  key: InventoryTab;
  label: string;
  icon: string;
  title: string;
  subtitle: string;
  headIcon: string;
  /** Any one of these codes shows the tab. */
  permissions: readonly string[];
}

const TABS: readonly TabDef[] = [
  { key: 'stock', label: A.TAB_STOCK, icon: 'inventory_2', title: S.STOCK_TITLE, subtitle: S.STOCK_SUBTITLE, headIcon: 'inventory_2', permissions: ['inventory.batch.view'] },
  { key: 'ledger', label: A.TAB_LEDGER, icon: 'receipt_long', title: S.LEDGER_TITLE, subtitle: S.LEDGER_SUBTITLE, headIcon: 'receipt_long', permissions: ['inventory.stock_ledger.view_own', 'inventory.stock_ledger.view_all'] },
  { key: 'allocation', label: A.TAB_ALLOCATION, icon: 'donut_large', title: A.ALLOCATION_TITLE, subtitle: A.ALLOCATION_SUBTITLE, headIcon: 'inventory_2', permissions: ['allocation.dashboard.view'] },
  { key: 'verify', label: A.TAB_VERIFY, icon: 'fact_check', title: S.VERIFY_TITLE, subtitle: S.VERIFY_SUBTITLE, headIcon: 'fact_check', permissions: ['inventory.stock_verification.perform'] },
];

const isTab = (v: unknown): v is InventoryTab => TABS.some((t) => t.key === v);

interface Kpi {
  icon: string;
  label: string;
  value: number | null;
  tone: 'amber' | 'ok' | 'warn' | 'err';
}

@Component({
  selector: 'tohfa-inventory-shell',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    StockListTabComponent,
    StockLedgerTabComponent,
    StockVerifyTabComponent,
    StockVarianceReviewComponent,
    AllocationDashboardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    ALLOCATION_STYLES,
    `
      .back-tile {
        display: inline-flex; align-items: center; justify-content: center;
        width: 36px; height: 36px; flex: none;
        border: var(--border-card); border-radius: 10px;
        background: var(--tohfa-surface); color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint); border-color: var(--tohfa-amber); color: var(--tohfa-brown);
      }
      .back-tile .material-symbols-outlined { font-size: var(--icon-btn); }
      .head-actions { display: flex; align-items: center; gap: var(--space-10); margin-left: auto; }
      .tohfa-btn { min-height: var(--tohfa-min-touch-target); border-radius: var(--tohfa-radius-button); white-space: nowrap; }
      .btn-export {
        background: var(--tohfa-surface); color: var(--tohfa-ink);
        border: var(--border-card); padding: 0 var(--space-16); font-size: var(--fs-dense);
      }
      .btn-export:hover { background: var(--tohfa-page); }
      .tohfa-btn .material-symbols-outlined { font-size: var(--icon-btn); }

      /* KPI tiles (design 25) */
      .kpis {
        display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-12);
        margin: 0; padding: 0; list-style: none;
      }
      .kpi {
        display: flex; align-items: center; gap: var(--space-14);
        padding: var(--space-18) var(--space-16);
        background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-card);
      }
      .kpi-chip {
        flex: none; width: var(--space-32); height: var(--space-32); border-radius: var(--r-sm);
        display: inline-flex; align-items: center; justify-content: center;
      }
      .kpi-chip .material-symbols-outlined { font-size: var(--icon-kpi-chip); }
      .kpi-chip.amber { background: var(--tohfa-amber-tint); color: var(--tohfa-amber); }
      .kpi-chip.ok { background: var(--ok-bg); color: var(--ok); }
      .kpi-chip.warn { background: var(--warn-bg); color: var(--warn); }
      .kpi-chip.err { background: var(--err-bg); color: var(--err); }
      .kpi-label { display: block; font-size: var(--fs-cap); font-weight: var(--fw-semi); color: var(--tohfa-slate); }
      .kpi-value { display: block; margin-top: var(--space-4); font-size: var(--fs-title); font-weight: var(--fw-xbold); line-height: 1.1; }

      /* Warehouse chip select (designs 26, 27) */
      .wh-chip {
        display: inline-flex; align-items: center; gap: var(--space-6);
        min-height: var(--tohfa-min-touch-target); padding: 0 var(--space-12);
        background: var(--tohfa-surface); border: var(--border-card); border-radius: var(--r-md);
      }
      .wh-chip:focus-within { box-shadow: var(--tohfa-focus-ring); }
      .wh-chip .material-symbols-outlined { color: var(--tohfa-brown); font-size: var(--icon-row-action); }
      .wh-chip select {
        width: auto; min-height: auto; padding: 0; border: none; background: transparent;
        color: var(--tohfa-brown); font-family: var(--font); font-size: var(--fs-dense); font-weight: var(--fw-bold);
        cursor: pointer; outline: none;
      }

      /* Tab row: identical on every tab */
      .tabs { display: flex; flex-wrap: wrap; gap: var(--space-8); }
      .tab {
        min-height: var(--tohfa-min-touch-target);
        display: inline-flex; align-items: center; gap: var(--space-6);
        padding: 0 var(--space-18);
        background: var(--tohfa-surface); color: var(--tohfa-ink);
        border: var(--border-card); border-radius: var(--r-tab);
        font-family: var(--font); font-size: var(--fs-cell); font-weight: var(--fw-bold); cursor: pointer;
      }
      .tab .material-symbols-outlined { font-size: var(--icon-row-action); color: var(--tohfa-brown); }
      .tab:hover { background: var(--tohfa-amber-tint); }
      .tab.active { background: var(--tohfa-amber); color: var(--tohfa-surface); border-color: var(--tohfa-amber); }
      .tab.active .material-symbols-outlined { color: var(--tohfa-surface); }

      @media (max-width: 1200px) {
        .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
    `,
  ],
  template: `
    <div class="page">
      <header class="page-head">
        <a routerLink="/inventory" class="back-tile" [attr.aria-label]="S.BACK_TO_INVENTORY" [attr.title]="S.BACK_TO_INVENTORY">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        </a>
        <span class="head-chip"><span class="material-symbols-outlined" aria-hidden="true">{{ current().headIcon }}</span></span>
        <div class="page-head-text">
          <h1 class="title">{{ current().title }}</h1>
        </div>
        <div class="head-actions" *ngIf="activeTab() === 'stock'">
          <button type="button" class="tohfa-btn btn-export" (click)="exportStock()">
            <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ S.EXPORT }}
          </button>
          <a *ngIf="canAddStock" class="tohfa-btn tohfa-btn-primary" routerLink="/goods-receipts">
            <span class="material-symbols-outlined" aria-hidden="true">add</span>{{ S.ADD_STOCK }}
          </a>
        </div>
        <label class="wh-chip head-actions" *ngIf="activeTab() === 'ledger' || (activeTab() === 'verify' && verificationId() === '')">
          <span class="material-symbols-outlined" aria-hidden="true">home</span>
          <span class="visually-hidden">{{ S.WAREHOUSE_SELECT }}</span>
          <select [ngModel]="warehouseId()" (ngModelChange)="warehouseId.set($event)">
            <option *ngIf="selection.showAll" value="">{{ S.ALL_WAREHOUSES }}</option>
            <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
          </select>
        </label>
        <a
          *ngIf="activeTab() === 'allocation' && canSetSplit"
          class="icon-btn"
          routerLink="/allocations/split"
          [attr.aria-label]="A.EDIT_SPLIT"
          [attr.title]="A.EDIT_SPLIT"
        >
          <span class="material-symbols-outlined" aria-hidden="true">edit</span>
        </a>
      </header>

      <ul class="kpis" *ngIf="activeTab() === 'stock'" [attr.aria-label]="S.KPI_REGION">
        <li class="kpi" *ngFor="let k of kpis()">
          <span class="kpi-chip" [ngClass]="k.tone" aria-hidden="true"><span class="material-symbols-outlined">{{ k.icon }}</span></span>
          <span>
            <span class="kpi-label">{{ k.label }}</span>
            <span class="kpi-value">{{ k.value ?? S.NONE }}</span>
          </span>
        </li>
      </ul>

      <nav class="tabs" role="tablist" [attr.aria-label]="A.TABS_LABEL">
        <button
          *ngFor="let t of visibleTabs"
          type="button"
          role="tab"
          class="tab"
          [class.active]="activeTab() === t.key"
          [attr.aria-selected]="activeTab() === t.key"
          (click)="select(t.key)"
        >
          <span class="material-symbols-outlined" aria-hidden="true">{{ t.icon }}</span>
          {{ t.label }}
        </button>
      </nav>

      <p *ngIf="visibleTabs.length === 0" class="tohfa-banner tohfa-banner-warning" role="alert">{{ S.NO_PERMISSION }}</p>
      <ng-container *ngIf="visibleTabs.length > 0" [ngSwitch]="activeTab()">
        <tohfa-stock-list-tab *ngSwitchCase="'stock'" [warehouses]="warehouses()" [warehouseId]="stockWarehouseId()" (kpisChange)="stockKpis.set($event)"></tohfa-stock-list-tab>
        <tohfa-stock-ledger-tab *ngSwitchCase="'ledger'" [warehouseId]="warehouseId()" [batchId]="batchId()" [warehouses]="warehouses()"
          (clearBatch)="select('ledger')"></tohfa-stock-ledger-tab>
        <tohfa-allocation-dashboard *ngSwitchCase="'allocation'"></tohfa-allocation-dashboard>
        <ng-container *ngSwitchCase="'verify'">
          <tohfa-stock-variance-review *ngIf="verificationId(); else counts" [verificationId]="verificationId()" [warehouses]="warehouses()"></tohfa-stock-variance-review>
          <ng-template #counts><tohfa-stock-verify-tab [warehouseId]="warehouseId()"></tohfa-stock-verify-tab></ng-template>
        </ng-container>
      </ng-container>
    </div>
  `,
})
export class InventoryShellComponent implements OnInit {
  private readonly stock = inject(StockTabsService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild(StockListTabComponent) private stockTab?: StockListTabComponent;

  readonly S = S;
  readonly A = A;
  readonly visibleTabs = TABS.filter((t) => t.permissions.some((p) => this.rbac.can(p)));
  // UI gating only; the API re-checks every call with requirePermission.
  readonly canSetSplit = this.rbac.can('allocation.channel_percentage.set');
  readonly canAddStock = this.rbac.can('inventory.goods_receipt.record');

  /** Stock is the default tab; a role without it falls back to its first visible tab. */
  readonly activeTab = signal<InventoryTab>(this.visibleTabs[0]?.key ?? 'stock');
  readonly current = computed(() => TABS.find((t) => t.key === this.activeTab()) ?? TABS[0]!);

  /** Empty when they could not be read: the screens then show a dash for the name. */
  readonly warehouses = signal<readonly StockWarehouse[]>([]);
  /** The chip select on Ledger and Verify; empty means every warehouse. */
  readonly selection = inject(ReadableWarehousesService).selection();
  readonly warehouseId = signal(this.selection.initialId);
  /** From `?warehouseId=` (the Warehouses list links here); null when absent or not a uuid. */
  private readonly requestedWarehouse = signal<string | null>(null);
  /** What the Stock tab's own warehouse filter opens on: '' leaves it at its default. */
  readonly stockWarehouseId = signal('');
  readonly batchId = signal('');
  readonly verificationId = signal('');

  /** Emitted by the Stock tab once its figures are known. */
  readonly stockKpis = signal<StockKpis | null>(null);
  readonly kpis = computed<Kpi[]>(() => {
    const k = this.stockKpis();
    return [
      { icon: 'inventory_2', label: S.KPI_TOTAL, value: k?.total ?? null, tone: 'amber' },
      { icon: 'eco', label: S.KPI_HEALTHY, value: k?.healthy ?? null, tone: 'ok' },
      { icon: 'warning', label: S.KPI_LOW, value: k?.low ?? null, tone: 'warn' },
      { icon: 'cancel', label: S.KPI_OUT, value: k?.out ?? null, tone: 'err' },
    ];
  });

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => {
      const requested = q.get('tab') ?? this.route.snapshot.data['tab'];
      const tab = isTab(requested) && this.visibleTabs.some((t) => t.key === requested) ? requested : this.activeTab();
      this.activeTab.set(tab);
      this.batchId.set(q.get('batchId') ?? '');
      this.verificationId.set(q.get('verificationId') ?? '');
      this.requestedWarehouse.set(parseWarehouseParam(q.get('warehouseId')));
      this.applyRequestedWarehouse();
    });

    this.stock
      .listWarehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((list) => {
        this.warehouses.set(list);
        this.applyRequestedWarehouse();
      });
  }

  private applyRequestedWarehouse(): void {
    const requested = this.requestedWarehouse();
    if (requested === null) return;
    const id = resolveWarehouseParam(requested, this.warehouseId(), this.selection, this.warehouses());
    this.warehouseId.set(id);
    this.stockWarehouseId.set(id);
  }

  select(tab: InventoryTab): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab, batchId: null, verificationId: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  exportStock(): void {
    this.stockTab?.exportCsv();
  }
}
