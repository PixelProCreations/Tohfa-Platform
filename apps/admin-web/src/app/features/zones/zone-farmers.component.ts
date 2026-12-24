/**
 * ZM-09 Zone Farmer List (mobile view `farmer_list`, also the Zone Details "Farmers" tab):
 * GET /admin/farmers?zoneId= with every page followed. The total in "N of T farmers" is the
 * summary's count for the zone, never the length of a half-loaded list. Search matches name, code or
 * phone; the Location / Farmer status / Farming type / Verification boxes are drawn inert as on
 * mobile. Export List is "not available"; View Farmer and View Farmer Profile show mobile's notes;
 * Transfer Zone opens Farmer Zone Transfer for that farmer (drawn only with zone.manage).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ZoneViewBase } from './zone-view-base';
import { filterZoneFarmers, findZone, toZoneFarmerView, type ZoneFarmerData } from './zones.logic';

@Component({
  selector: 'tohfa-zone-farmers',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <div class="card">
      <div class="filters">
        <label class="field">
          <span class="label">{{ s['zones.ui.zone'] }}</span>
          <select class="select" [ngModel]="store.zoneId()" (ngModelChange)="selectZone($event)">
            <option *ngIf="store.zoneId() === null" [ngValue]="null">{{ dash }}</option>
            <option *ngFor="let z of store.zones()" [ngValue]="z.id">{{ label(z) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.searchFarmers'] }}</span>
          <input class="input" type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        </label>
        <div class="field"><span class="label">{{ s['zones.ui.location'] }}</span><span class="fake-select">{{ valueLabel('All') }}</span></div>
        <div class="field"><span class="label">{{ s['zones.ui.farmerStatus'] }}</span><span class="fake-select">{{ valueLabel('All') }}</span></div>
        <div class="field"><span class="label">{{ s['zones.ui.farmingType'] }}</span><span class="fake-select">{{ valueLabel('All') }}</span></div>
        <div class="field"><span class="label">{{ s['zones.ui.verification'] }}</span><span class="fake-select">{{ valueLabel('All') }}</span></div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" (click)="store.notifyUnavailable()">{{ s['zones.ui.exportList'] }}</button>
        <button type="button" class="btn btn-primary" (click)="assign()">{{ s['zones.ui.title.assignFarmers'] }}</button>
      </div>
    </div>

    <tohfa-customer-state *ngIf="zone() !== undefined && pool.loading() && pool.items().length === 0; else loaded" kind="loading"></tohfa-customer-state>
    <ng-template #loaded>
      <tohfa-customer-state
        *ngIf="zone() !== undefined && pool.items().length === 0 && pool.error() !== null; else list"
        kind="error"
        [message]="error()"
        (retry)="pool.retry()"
      ></tohfa-customer-state>
    </ng-template>

    <ng-template #list>
      <p class="count-line">{{ t('zones.farmers.countHeader', { shown: filtered().length, total: figure(zone()?.farmersCount ?? null), zone: zoneName() }) }}</p>
      <div *ngIf="filtered().length === 0" class="card"><p class="muted">{{ t('zones.farmers.empty', { zone: zoneName() }) }}</p></div>
      <div class="list-grid">
        <div *ngFor="let f of filtered()" class="card">
          <div class="row-between">
            <p class="name">{{ f.name }}</p>
            <div class="row">
              <span [class]="statusBadge(f.status)">{{ valueLabel(f.status) }}</span>
              <span [class]="verificationBadge(f.verification)">{{ valueLabel(f.verification) }}</span>
            </div>
          </div>
          <p class="meta">{{ t('zones.farmers.codeLoc', { code: f.code, location: f.location ?? dash }) }}</p>
          <p class="meta">
            {{ t('zones.farmers.metaLine', { phone: f.phone, type: f.farmingType ?? dash, acres: f.acres === null ? dash : t('zones.farmers.acresValue', { acres: f.acres }) }) }}
          </p>
          <div class="btn-row">
            <button type="button" class="btn" (click)="viewFarmer(f)">{{ s['zones.ui.viewFarmer'] }}</button>
            <button *ngIf="store.canManage" type="button" class="btn" (click)="transfer(f)">{{ s['zones.ui.transferZone'] }}</button>
          </div>
          <button type="button" class="btn btn-block" (click)="profile(f)">{{ s['zones.ui.viewFarmerProfile'] }}</button>
        </div>
      </div>
      <!-- Pages load automatically; this is mobile's manual nudge while pages remain. -->
      <div *ngIf="pool.hasMore()" class="btn-row">
        <button type="button" class="btn" [disabled]="pool.loading()" (click)="pool.loadMore()">
          {{ left() === null ? s['zones.farmers.showMore'] : t('zones.farmers.showMoreLeft', { count: left() ?? 0 }) }}
        </button>
      </div>
    </ng-template>
  `,
  styles: [
    `
      .btn-block {
        margin-top: var(--space-8);
      }
    `,
  ],
})
export class ZoneFarmersComponent extends ZoneViewBase {
  readonly pool = this.store.zoneFarmers;
  readonly query = signal('');
  readonly zone = computed(() => findZone(this.store.zones(), this.store.zoneId()));
  readonly zoneName = computed(() => this.zone()?.name || this.dash);
  readonly farmers = computed<ZoneFarmerData[]>(() => this.pool.items().map(toZoneFarmerView));
  readonly filtered = computed(() => filterZoneFarmers(this.farmers(), this.query()));
  readonly left = computed(() => {
    const total = this.zone()?.farmersCount ?? null;
    return total === null ? null : Math.max(0, total - this.pool.items().length);
  });
  readonly error = computed(() => errorMessage(this.pool.error()));

  assign(): void {
    this.store.assignStep.set(1);
    this.store.go('assign_farmers', { from: 'farmer_list' });
  }

  viewFarmer(f: ZoneFarmerData): void {
    this.store.notice.set({ title: f.name, body: this.t('zones.farmers.detailsBody', { code: f.code, location: f.location ?? this.dash }) });
  }

  profile(f: ZoneFarmerData): void {
    this.store.notice.set({ title: f.name, body: this.s['zones.farmers.profileUnavailable'] });
  }

  transfer(f: ZoneFarmerData): void {
    this.store.transferFarmer.set(f);
    this.store.go('farmer_transfer', { zone: f.zoneId });
  }
}
