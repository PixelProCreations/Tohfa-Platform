/**
 * ZM-01 Zone Dashboard (mobile view `dashboard`): eight KPI cards, the four actions, farmer /
 * location / warehouse distribution, recently created zones, zones requiring attention and
 * unassigned farmers. Every figure is zones.logic zoneKpis / farmerDistribution / attentionItems;
 * a figure with no source (total locations, the per-location unassigned split) is the dash.
 * Layout is a web grid; content and order follow mobile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { ZoneViewBase } from './zone-view-base';
import {
  attentionItems,
  farmerDistribution,
  findZone,
  percentWidth,
  recentZones,
  shareOfMax,
  warehouseDistribution,
  zoneKpis,
  type AttentionItem,
  type ZoneData,
} from './zones.logic';

@Component({
  selector: 'tohfa-zone-dashboard',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <tohfa-customer-state
      *ngIf="store.zonesState() === 'empty'"
      kind="empty"
      icon="location_off"
      [title]="s['zones.empty.title']"
      [subtitle]="s['zones.empty.subtitle']"
    ></tohfa-customer-state>

    <div class="zm-kpi-grid">
      <button type="button" class="zm-kpi tone-amber" (click)="store.go('list')">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">map</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.totalZones'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().totalZones) }}</span>
        </span>
      </button>
      <div class="zm-kpi tone-ok">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">task_alt</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.activeZones'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().activeZones) }}</span>
        </span>
      </div>
      <div class="zm-kpi tone-warn">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">pause_circle</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.inactiveZones'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().inactiveZones) }}</span>
        </span>
      </div>
      <div class="zm-kpi tone-info">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">storefront</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.totalLocations'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().totalLocations) }}</span>
        </span>
      </div>
      <div class="zm-kpi tone-ok">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">groups</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.title.assignedFarmers'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().assignedFarmers) }}</span>
          <span class="zm-kpi-sub" *ngIf="kpis().registeredFarmers !== null">{{ t('zones.kpi.ofRegistered', { count: kpis().registeredFarmers ?? 0 }) }}</span>
        </span>
      </div>
      <div class="zm-kpi tone-err">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">person_off</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.unassignedFarmers'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().unassignedFarmers) }}</span>
          <span class="zm-kpi-sub">{{ s['zones.kpi.needZone'] }}</span>
        </span>
      </div>
      <div class="zm-kpi tone-amber">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">warehouse</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.mainWarehouses'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().mainWarehouses) }}</span>
        </span>
      </div>
      <div class="zm-kpi tone-info">
        <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">store</span></span>
        <span>
          <span class="zm-kpi-label">{{ s['zones.ui.subWarehouses'] }}</span>
          <span class="zm-kpi-val">{{ figure(kpis().subWarehouses) }}</span>
        </span>
      </div>
    </div>

    <section class="zm-panel" style="margin-bottom: var(--space-16);">
      <div class="zm-panel-head">
        <h2>Quick Actions</h2>
      </div>
      <div class="zm-panel-body">
        <div class="qa-bar">
          <button type="button" class="qa-tile primary" (click)="store.go('add_zone')">
            <span class="material-symbols-outlined" aria-hidden="true">add_location_alt</span>
            <span>{{ s['zones.ui.createNewZone'] }}</span>
          </button>
          <button type="button" class="qa-tile" (click)="store.go('list')">
            <span class="material-symbols-outlined" aria-hidden="true">format_list_bulleted</span>
            <span>{{ s['zones.ui.viewAllZones'] }}</span>
          </button>
          <button type="button" class="qa-tile" (click)="assign()">
            <span class="material-symbols-outlined" aria-hidden="true">group_add</span>
            <span>{{ s['zones.ui.title.assignFarmers'] }}</span>
          </button>
          <button type="button" class="qa-tile" (click)="store.go('zone_reports')">
            <span class="material-symbols-outlined" aria-hidden="true">assessment</span>
            <span>{{ s['zones.ui.viewReports'] }}</span>
          </button>
        </div>
      </div>
    </section>

    <div class="grid-3 dash-grid">
      <section class="zm-panel">
        <div class="zm-panel-head">
          <h2>{{ s['zones.ui.zoneWiseFarmerDistribution'] }}</h2>
        </div>
        <div class="zm-panel-body">
          <p *ngIf="farmerRows().length === 0" class="muted">{{ s['zones.empty.subtitle'] }}</p>
          <div *ngFor="let r of farmerRows()" class="dist-row">
            <div class="row-between"><span>{{ r.name }}</span><strong>{{ figure(r.count) }}</strong></div>
            <div class="bar-track"><div class="bar-fill" [style.width]="width(r.ratio)"></div></div>
          </div>
        </div>
      </section>

      <section class="zm-panel">
        <div class="zm-panel-head">
          <h2>{{ s['zones.ui.zoneWiseLocationDistribution'] }}</h2>
        </div>
        <div class="zm-panel-body">
          <!-- No location resource exists: every zone's count is the dash and its bar is empty. -->
          <div *ngFor="let z of store.zones()" class="dist-row">
            <div class="row-between"><span>{{ z.name }}</span><strong>{{ figure(z.locationsCount) }}</strong></div>
            <div class="bar-track"><div class="bar-fill" [style.width]="share(z.locationsCount)"></div></div>
          </div>
        </div>
      </section>

      <section class="zm-panel">
        <div class="zm-panel-head">
          <h2>{{ s['zones.ui.zoneWiseWarehouseDistribution'] }}</h2>
        </div>
        <div class="zm-panel-body">
          <div *ngFor="let r of warehouseRows()" class="kv">
            <span class="kv-label">{{ r.name }}</span>
            <span class="kv-value">{{ r.warehouse ?? s['zones.warehouse.none'] }}</span>
          </div>
        </div>
      </section>
    </div>

    <div class="grid-3 dash-grid">
      <section class="zm-panel">
        <div class="zm-panel-head">
          <h2>{{ s['zones.ui.recentlyCreatedZones'] }}</h2>
        </div>
        <div class="zm-panel-body">
          <button *ngFor="let z of newest()" type="button" class="click-row" (click)="store.go('details', { zone: z.id })">
            <span>
              <p class="name">{{ z.name }}</p>
              <p class="meta">{{ t('zones.fmt.createdMeta', { code: z.code, date: z.createdDate ?? dash }) }}</p>
            </span>
            <span [class]="statusBadge(z.status)">{{ valueLabel(z.status) }}</span>
          </button>
        </div>
      </section>

      <section class="zm-panel">
        <div class="zm-panel-head">
          <h2>{{ t('zones.dashboard.attentionTitle', { count: attention().length }) }}</h2>
        </div>
        <div class="zm-panel-body">
          <p *ngIf="attention().length === 0" class="muted">{{ s['zones.attention.none'] }}</p>
          <button *ngFor="let a of attention()" type="button" class="click-row" (click)="review(a)">
            <span>
              <p class="name">{{ a.zoneName }}</p>
              <p class="meta">{{ t(a.kind === 'inactive' ? 'zones.attention.inactive' : 'zones.attention.noWarehouse', { zone: a.zoneName }) }}</p>
            </span>
            <span class="link-btn">{{ s['zones.attention.review'] }}</span>
          </button>
        </div>
      </section>

      <section class="zm-panel">
        <div class="zm-panel-head">
          <h2>{{ s['zones.ui.unassignedFarmers2'] }}</h2>
        </div>
        <div class="zm-panel-body stack">
          <!-- The per-location split has no source (a farmer's registered location is not in any read): one dashed row. -->
          <div>
            <div class="kv">
              <span class="kv-label">{{ s['zones.dashboard.unassignedLabel'] }}</span>
              <span class="kv-value">{{ figure(kpis().unassignedFarmers) }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ s['zones.dashboard.unassignedByLocation'] }}</span>
              <span class="kv-value">{{ dash }}</span>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-block" (click)="assign()">{{ s['zones.ui.title.assignFarmers'] }}</button>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .qa-bar {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
      }

      .qa-tile {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: 13px 16px;
        border-radius: var(--r-card);
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
      }

      .qa-tile .material-symbols-outlined {
        font-size: 20px;
        color: var(--tohfa-amber);
      }

      .qa-tile:hover {
        border-color: var(--tohfa-amber);
        background: #fdfaf5;
        transform: translateY(-1px);
      }

      .qa-tile.primary {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber-border);
        color: var(--tohfa-brown);
      }

      .dash-grid {
        align-items: stretch;
        margin-bottom: var(--space-16);
      }

      .dash-grid:last-child {
        margin-bottom: 0;
      }

      @media (max-width: 1000px) {
        .qa-bar {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 600px) {
        .qa-bar {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class ZoneDashboardComponent extends ZoneViewBase {
  readonly kpis = computed(() => zoneKpis(this.store.zonesReady() ? this.store.zones() : undefined, this.store.summary(), this.store.warehouses()));
  readonly farmerRows = computed(() => farmerDistribution(this.store.zones(), this.store.summary()));
  readonly warehouseRows = computed(() => warehouseDistribution(this.store.zones()));
  readonly newest = computed<ZoneData[]>(() => recentZones(this.store.zones(), 3));
  readonly attention = computed<AttentionItem[]>(() => attentionItems(this.store.zones()));

  width(ratio: number | null): string {
    return percentWidth(ratio);
  }

  share(count: number | null): string {
    return shareOfMax(count, 0);
  }

  assign(): void {
    this.store.assignStep.set(1);
    this.store.go('assign_farmers', { from: 'dashboard', zone: null });
  }

  review(item: AttentionItem): void {
    const target = findZone(this.store.zones(), item.zoneId);
    if (target !== undefined) this.store.go('zone_status_deactivation', { zone: target.id, from: 'dashboard' });
  }
}
