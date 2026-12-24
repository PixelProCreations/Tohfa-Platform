/**
 * ZM-03 Zone Details (mobile view `details`): the zone card (manager from GET /admin/zones/{id},
 * created day, Edit Zone and Status), and the four tabs. Overview: Locations / Farmers / Warehouses /
 * Farm area cards, then verified and active farmers "of" the total (from the zone's farmer list,
 * honest only once every page is in), description, the manager's masked contact and the boundary
 * (no source: the dash), with Assign Farmers and Open Map. Locations, Farmers and Warehouses draw the
 * same content as Location Management, Zone Farmer List and Zone Warehouse Mapping, as on mobile.
 *
 * Edit Zone is drawn only with zone.manage (the PATCH needs it); the server still decides.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { ERROR_STRINGS } from '../customers/customers.strings';
import { ZoneFarmersComponent } from './zone-farmers.component';
import { ZoneLocationsComponent } from './zone-locations.component';
import { ZoneViewBase } from './zone-view-base';
import { ZoneWarehousesComponent } from './zone-warehouses.component';
import { DETAILS_TABS, type DetailsTab } from './zones.logic';

@Component({
  selector: 'tohfa-zone-details',
  standalone: true,
  imports: [CommonModule, CustomerStateComponent, ZoneLocationsComponent, ZoneFarmersComponent, ZoneWarehousesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <tohfa-customer-state
      *ngIf="store.selectedZone().id === ''; else found"
      kind="empty"
      icon="search_off"
      [title]="notFound"
    ></tohfa-customer-state>

    <ng-template #found>
      <ng-container *ngIf="store.selectedZone() as z">
        <div class="card">
          <div class="row-between" style="flex-wrap: wrap;">
            <div>
              <div class="row">
                <p class="name" style="font-size: var(--fs-section);">{{ z.name }}</p>
                <span [class]="statusBadge(z.status)">{{ valueLabel(z.status) }}</span>
              </div>
              <p class="meta">{{ t('zones.fmt.detailCodeLine', { code: z.code, shortCode: z.shortCode, district: z.district ?? dash }) }}</p>
            </div>
            <div class="row">
              <button *ngIf="store.canManage" type="button" class="btn btn-primary" (click)="store.go('edit_zone', { zone: z.id })">
                <span class="material-symbols-outlined" style="font-size: 17px;" aria-hidden="true">edit</span>
                <span>{{ s['zones.ui.title.editZone'] }}</span>
              </button>
              <button type="button" class="btn" (click)="store.go('zone_status_deactivation', { zone: z.id, from: 'details' })">
                {{ s['zones.ui.status'] }}
              </button>
            </div>
          </div>
          <hr class="divider" />
          <div class="grid-2">
            <div class="kv" style="border-top: 0; padding: var(--space-4) 0;">
              <span class="kv-label">{{ s['zones.ui.zoneManager'] }}</span>
              <span class="kv-value">{{ !z.managerLoaded ? dash : (z.manager ?? s['zones.manager.none']) }}</span>
            </div>
            <div class="kv" style="border-top: 0; padding: var(--space-4) 0;">
              <span class="kv-label">{{ s['zones.ui.created'] }}</span>
              <span class="kv-value">{{ z.createdDate ?? dash }}</span>
            </div>
          </div>
        </div>

        <div class="tabs" role="tablist">
          <button
            *ngFor="let tab of tabs"
            type="button"
            role="tab"
            class="tab"
            [class.active]="store.tab() === tab"
            [attr.aria-selected]="store.tab() === tab"
            (click)="selectTab(tab)"
          >
            {{ valueLabel(tab) }}
          </button>
        </div>

        <ng-container [ngSwitch]="store.tab()">
          <ng-container *ngSwitchCase="'Overview'">
            <div class="zm-kpi-grid">
              <div class="zm-kpi tone-amber">
                <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">storefront</span></span>
                <span>
                  <span class="zm-kpi-label">{{ s['zones.ui.locations'] }}</span>
                  <span class="zm-kpi-val">{{ figure(z.locationsCount) }}</span>
                </span>
              </div>
              <div class="zm-kpi tone-info">
                <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">groups</span></span>
                <span>
                  <span class="zm-kpi-label">{{ s['zones.ui.farmers'] }}</span>
                  <span class="zm-kpi-val">{{ figure(z.farmersCount) }}</span>
                </span>
              </div>
              <div class="zm-kpi tone-warn">
                <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">warehouse</span></span>
                <span>
                  <span class="zm-kpi-label">{{ s['zones.ui.warehouses'] }}</span>
                  <span class="zm-kpi-val">{{ figure(z.warehousesCount) }}</span>
                </span>
              </div>
              <div class="zm-kpi tone-ok">
                <span class="zm-kpi-icon" aria-hidden="true"><span class="material-symbols-outlined">map</span></span>
                <span>
                  <span class="zm-kpi-label">{{ s['zones.ui.farmAreaAcres'] }}</span>
                  <span class="zm-kpi-val">{{ figure(z.farmAreaAcres) }}</span>
                </span>
              </div>
            </div>

            <section class="zm-panel">
              <div class="zm-panel-head">
                <h2>Zone Details &amp; Coverage</h2>
              </div>
              <div class="zm-panel-body">
                <div class="kv">
                  <span class="kv-label">{{ s['zones.ui.verifiedFarmers'] }}</span>
                  <span class="kv-value">{{ t('zones.fmt.ofTotal', { part: figure(z.verifiedFarmers), total: figure(z.farmersCount) }) }}</span>
                </div>
                <div class="kv">
                  <span class="kv-label">{{ s['zones.ui.activeFarmers'] }}</span>
                  <span class="kv-value">{{ t('zones.fmt.ofTotal', { part: figure(z.activeFarmers), total: figure(z.farmersCount) }) }}</span>
                </div>
                <div class="kv">
                  <span class="kv-label">{{ s['zones.ui.description'] }}</span>
                  <span class="kv-value">{{ z.description ?? dash }}</span>
                </div>
                <div class="kv">
                  <span class="kv-label">{{ s['zones.ui.contact'] }}</span>
                  <span class="kv-value">{{ z.contact ?? dash }}</span>
                </div>
                <div class="kv">
                  <span class="kv-label">{{ s['zones.ui.boundary'] }}</span>
                  <span class="kv-value">{{ z.boundaryPoints === null ? dash : t('zones.fmt.points', { count: z.boundaryPoints }) }}</span>
                </div>
              </div>
            </section>

            <div class="btn-row">
              <button type="button" class="btn" (click)="store.go('zone_map', { zone: z.id })">
                <span class="material-symbols-outlined" style="font-size: 17px;" aria-hidden="true">map</span>
                <span>{{ s['zones.ui.openMap'] }}</span>
              </button>
              <button type="button" class="btn btn-primary" (click)="assign()">
                <span class="material-symbols-outlined" style="font-size: 17px;" aria-hidden="true">group_add</span>
                <span>{{ s['zones.ui.title.assignFarmers'] }}</span>
              </button>
            </div>
          </ng-container>

          <tohfa-zone-locations *ngSwitchCase="'Locations'"></tohfa-zone-locations>
          <tohfa-zone-farmers *ngSwitchCase="'Farmers'"></tohfa-zone-farmers>
          <tohfa-zone-warehouses *ngSwitchCase="'Warehouses'"></tohfa-zone-warehouses>
        </ng-container>
      </ng-container>
    </ng-template>
  `,
})
export class ZoneDetailsComponent extends ZoneViewBase {
  readonly tabs = DETAILS_TABS;
  /** An unknown or out-of-scope zone id (mobile draws NO_ZONE; the web says so). */
  readonly notFound = ERROR_STRINGS['NOT_FOUND'] ?? '';

  /** A tab switch replaces the history entry: mobile tabs are not a stack step. */
  selectTab(tab: DetailsTab): void {
    this.store.go('details', { tab }, true);
  }

  assign(): void {
    this.store.assignStep.set(1);
    this.store.go('assign_farmers', { from: 'details' });
  }
}
