/**
 * ZM-10 Assign Farmers (`assign_farmers`, a four-step wizard) and ZM-11 Bulk Farmer Assignment
 * (`bulk_assign`, two steps), as on mobile.
 *
 * The farmer pool is GET /admin/farmers with every page (mobile useFarmersAllPages): the unassigned
 * ones (no zone, not disabled) are eligible; the bulk list also shows the already-assigned and
 * disabled ones, greyed. The API has no location resource and no assignment endpoint, so — exactly
 * as on mobile — step 2 / the target location always reads "No locations in this zone yet", and
 * Confirm Assignment / Confirm Bulk Assignment are "Not available yet". Nothing is written.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ZoneViewBase } from './zone-view-base';
import {
  NO_LOCATIONS,
  bulkCatalog,
  bulkExistingFarmers,
  bulkSelection,
  filterBulkFarmers,
  filterUnassigned,
  isEligible,
  regLocationOptions,
  unassignedFarmers,
  type BulkFarmerItem,
  type BulkFilters,
  type LocationData,
  type UnassignedFarmerData,
  type ZoneData,
} from './zones.logic';

const BULK_PAGE = 10;

@Component({
  selector: 'tohfa-zone-assign',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <div class="card">
      <div class="row">
        <span class="badge badge-info">{{ t('zones.ui.stepOf', { step: step(), total: 4 }) }}</span>
        <strong>{{ stepTitle() }}</strong>
      </div>
      <div class="stepper"><span *ngFor="let n of [1, 2, 3, 4]" [class.on]="n <= step()"></span></div>
      <div *ngIf="step() >= 2 && zone() as z" class="row" style="margin-top: var(--space-10)">
        <button type="button" class="link-btn" (click)="setStep(1)">{{ s['zones.ui.zone3'] }} {{ z.name }}</button>
        <ng-container *ngIf="step() >= 3 && location() as loc">
          <span>›</span>
          <button type="button" class="link-btn" (click)="setStep(2)">{{ s['zones.ui.location2'] }} {{ loc.name }}</button>
        </ng-container>
      </div>
    </div>

    <ng-container [ngSwitch]="step()">
      <ng-container *ngSwitchCase="1">
        <div class="row-between">
          <h2 class="section-title">{{ s['zones.ui.step.selectZone'] }}</h2>
          <span class="muted">{{ t('zones.ui.activeZonesCount', { count: activeZones().length }) }}</span>
        </div>
        <div class="list-grid">
          <button *ngFor="let z of activeZones()" type="button" class="card choice" [class.selected]="zone()?.id === z.id" (click)="chooseZone(z)">
            <span>
              <span class="row"><span class="name">{{ z.name }}</span><span class="badge badge-muted">{{ z.shortCode }}</span></span>
              <span class="meta">{{ t('zones.assign.zoneSubtitle', { locations: figure(z.locationsCount), farmers: figure(z.farmersCount) }) }}</span>
            </span>
            <span class="badge badge-info">{{ s['zones.ui.choose'] }}</span>
          </button>
        </div>
        <div class="card"><button type="button" class="link-btn" (click)="toBulk()">{{ s['zones.ui.needBulkAssignmentSwitchToBulk'] }}</button></div>
      </ng-container>

      <ng-container *ngSwitchCase="2">
        <div class="row-between">
          <h2 class="section-title">{{ t('zones.ui.selectLocationIn', { zone: zone()?.name ?? s['zones.ui.zone'] }) }}</h2>
          <span class="muted">{{ t('zones.ui.locationsCount', { count: zoneLocations().length }) }}</span>
        </div>
        <div *ngIf="zoneLocations().length === 0" class="card">
          <p class="name">{{ s['zones.ui.noLocationsInThisZoneYet'] }}</p>
          <p class="meta">{{ s['zones.ui.goBackAndChooseAnotherZone'] }}</p>
        </div>
        <button *ngFor="let loc of zoneLocations()" type="button" class="card choice" (click)="chooseLocation(loc)">
          <span>
            <span class="name">{{ loc.name }}</span>
            <span class="meta">{{ t('zones.ui.farmersAndType', { count: loc.farmersCount, type: valueLabel(loc.type) }) }}</span>
          </span>
          <span class="badge badge-info">{{ s['zones.ui.choose'] }}</span>
        </button>
        <div class="btn-row"><button type="button" class="btn" (click)="setStep(1)">{{ s['zones.ui.back'] }}</button></div>
      </ng-container>

      <ng-container *ngSwitchCase="3">
        <h2 class="section-title">{{ t('zones.ui.selectFarmersFor', { location: location()?.name ?? s['zones.ui.location'] }) }}</h2>
        <div class="card">
          <label class="field">
            <span class="label">{{ s['zones.ui.searchExistingFarmers'] }}</span>
            <input class="input" type="search" [placeholder]="s['zones.ui.nameIdOrRegisteredLocation']" [ngModel]="search()" (ngModelChange)="search.set($event)" />
          </label>
          <div class="btn-row">
            <button type="button" class="btn" (click)="selectShown()">{{ s['zones.ui.selectAllShown'] }}</button>
            <button type="button" class="btn" (click)="selected.set([])">{{ s['zones.ui.clear'] }}</button>
          </div>
        </div>
        <tohfa-customer-state *ngIf="pool.loading() && pool.items().length === 0" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngIf="poolFailed()" kind="error" [message]="poolError()" (retry)="pool.retry()"></tohfa-customer-state>
        <p class="count-line">{{ t('zones.ui.selectedShown', { selected: selected().length, shown: shown().length }) }}</p>
        <div *ngIf="shown().length === 0 && !pool.loading() && !poolFailed()" class="card">
          <p class="name">{{ s['zones.ui.noMatchingUnassignedFarmers'] }}</p>
          <p class="meta">{{ s['zones.ui.tryClearingYourSearchFilterOr'] }}</p>
        </div>
        <div class="list-grid">
          <label *ngFor="let f of shown()" class="card choice" [class.selected]="selected().includes(f.id)">
            <input type="checkbox" class="check" [checked]="selected().includes(f.id)" (change)="toggle(f.id)" />
            <span class="spacer">
              <span class="row"><span class="name">{{ f.name }}</span><span [class]="verificationBadge(f.verification)">{{ valueLabel(f.verification) }}</span></span>
              <span class="meta">{{ t('zones.assign.registeredIn', { code: f.code, location: f.registeredLocation ?? dash }) }}</span>
            </span>
          </label>
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="setStep(2)">{{ s['zones.ui.back'] }}</button>
          <button type="button" class="btn btn-primary" [disabled]="selected().length === 0" (click)="setStep(4)">
            {{ t('zones.ui.reviewCount', { count: selected().length }) }}
          </button>
        </div>
      </ng-container>

      <ng-container *ngSwitchCase="4">
        <h2 class="section-title">{{ s['zones.ui.step.review'] }}</h2>
        <div class="card">
          <div class="kv"><span class="kv-label">{{ s['zones.ui.zone'] }}</span><span class="kv-value">{{ zone()?.name ?? dash }}</span></div>
          <div class="kv"><span class="kv-label">{{ s['zones.ui.location'] }}</span><span class="kv-value">{{ location()?.name ?? dash }}</span></div>
          <div class="kv"><span class="kv-label">{{ s['zones.ui.farmers'] }}</span><span class="kv-value">{{ selectedFarmers().length }}</span></div>
          <div *ngFor="let f of selectedFarmers()" class="row-between kv">
            <span><span class="name">{{ f.name }}</span><span class="meta">{{ t('zones.assign.registeredIn', { code: f.code, location: f.registeredLocation ?? dash }) }}</span></span>
            <span [class]="verificationBadge(f.verification)">{{ valueLabel(f.verification) }}</span>
          </div>
          <button type="button" class="link-btn" (click)="toBulk()">{{ s['zones.ui.needBulkAssignmentSwitchToBulk'] }}</button>
        </div>
        <div class="btn-row">
          <button type="button" class="btn" (click)="setStep(3)">{{ s['zones.ui.back'] }}</button>
          <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">{{ s['zones.ui.confirmAssignment'] }}</button>
        </div>
      </ng-container>
    </ng-container>
  `,
})
export class ZoneAssignComponent extends ZoneViewBase {
  readonly pool = this.store.allFarmers;
  readonly step = this.store.assignStep;
  readonly locationId = signal('');
  readonly search = signal('');
  readonly selected = signal<string[]>([]);

  readonly activeZones = computed(() => this.store.zones().filter((z) => z.status === 'Active'));
  readonly zone = computed<ZoneData | undefined>(() => this.activeZones().find((z) => z.id === this.store.assignZoneId()) ?? this.activeZones()[0]);
  readonly zoneLocations = computed<LocationData[]>(() => NO_LOCATIONS.filter((l) => l.zoneId === this.zone()?.id));
  readonly location = computed(() => this.zoneLocations().find((l) => l.id === this.locationId()) ?? this.zoneLocations()[0]);
  readonly unassigned = computed<UnassignedFarmerData[]>(() => unassignedFarmers(this.pool.items()));
  readonly shown = computed(() => filterUnassigned(this.unassigned(), this.search()));
  readonly selectedFarmers = computed(() => this.unassigned().filter((f) => this.selected().includes(f.id)));
  readonly poolFailed = computed(() => this.pool.error() !== null && this.pool.items().length === 0);
  readonly poolError = computed(() => errorMessage(this.pool.error()));
  readonly stepTitle = computed(() => {
    const keys = { 1: 'zones.ui.step.selectZone', 2: 'zones.ui.step.selectLocation', 3: 'zones.ui.step.selectFarmers', 4: 'zones.ui.step.review' } as const;
    return this.s[keys[this.step()]];
  });

  setStep(step: 1 | 2 | 3 | 4): void {
    this.step.set(step);
  }

  chooseZone(z: ZoneData): void {
    this.store.assignZoneId.set(z.id);
    this.locationId.set(NO_LOCATIONS.find((l) => l.zoneId === z.id)?.id ?? '');
    this.step.set(2);
  }

  chooseLocation(loc: LocationData): void {
    this.locationId.set(loc.id);
    this.step.set(3);
  }

  toggle(id: string): void {
    this.selected.update((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  selectShown(): void {
    this.selected.update((prev) => Array.from(new Set([...prev, ...this.shown().map((f) => f.id)])));
  }

  toBulk(): void {
    this.store.bulkStep.set(1);
    this.store.go('bulk_assign', { from: this.store.from() });
  }
}

@Component({
  selector: 'tohfa-zone-bulk-assign',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <div class="card">
      <div class="row">
        <span class="badge badge-info">{{ t('zones.ui.stepOf', { step: step(), total: 2 }) }}</span>
        <strong>{{ step() === 1 ? s['zones.ui.bulk.stepTarget'] : s['zones.ui.bulk.stepPreview'] }}</strong>
      </div>
      <div class="stepper"><span *ngFor="let n of [1, 2]" [class.on]="n <= step()"></span></div>
    </div>

    <ng-container *ngIf="step() === 1; else preview">
      <div class="grid-2">
        <div class="card">
          <label class="field">
            <span class="label">{{ s['zones.ui.targetZone'] }}</span>
            <select class="select" [ngModel]="targetZoneId()" (ngModelChange)="targetZoneId.set($event); targetLocationId.set('')">
              <option [ngValue]="''" disabled>{{ s['zones.ui.chooseZone'] }}</option>
              <option *ngFor="let z of activeZones()" [ngValue]="z.id">{{ label(z) }} · {{ t('zones.ui.locationsCount', { count: locationsOf(z.id).length }) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ s['zones.ui.targetLocation'] }}</span>
            <select class="select" [disabled]="!targetZone()" [ngModel]="targetLocationId()" (ngModelChange)="targetLocationId.set($event)">
              <option [ngValue]="''" disabled>{{ s['zones.ui.chooseLocation'] }}</option>
              <option *ngFor="let loc of targetLocations()" [ngValue]="loc.id">{{ loc.name }} ({{ valueLabel(loc.type) }})</option>
            </select>
          </label>
        </div>

        <div class="card">
          <h2 class="section-title">{{ s['zones.ui.findFarmers'] }}</h2>
          <div class="grid-2">
            <label class="field">
              <span class="label">{{ s['zones.ui.search'] }}</span>
              <input class="input" type="search" [placeholder]="s['zones.ui.nameOrFarmerId']" [ngModel]="filters().query" (ngModelChange)="setFilter({ query: $event })" />
            </label>
            <label class="field">
              <span class="label">{{ s['zones.ui.district'] }}</span>
              <select class="select" [ngModel]="filters().district" (ngModelChange)="setFilter({ district: $event })">
                <option *ngFor="let o of districts" [ngValue]="o">{{ valueLabel(o) }}</option>
              </select>
            </label>
            <label class="field">
              <span class="label">{{ s['zones.ui.registeredLocation'] }}</span>
              <select class="select" [ngModel]="filters().location" (ngModelChange)="setFilter({ location: $event })">
                <option *ngFor="let o of locationOptions()" [ngValue]="o">{{ o === 'All' ? valueLabel(o) : o }}</option>
              </select>
            </label>
            <label class="field">
              <span class="label">{{ s['zones.ui.verification'] }}</span>
              <select class="select" [ngModel]="filters().verification" (ngModelChange)="setFilter({ verification: $event })">
                <option *ngFor="let o of verifications" [ngValue]="o">{{ valueLabel(o) }}</option>
              </select>
            </label>
          </div>
          <div class="btn-row">
            <button type="button" class="btn" (click)="selectEligible()">{{ t('zones.ui.selectAllEligible', { count: eligibleFiltered().length }) }}</button>
            <button type="button" class="btn" (click)="selected.set([])">{{ s['zones.ui.clear'] }}</button>
          </div>
        </div>
      </div>

      <tohfa-customer-state *ngIf="pool.loading() && pool.items().length === 0" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="poolFailed()" kind="error" [message]="poolError()" (retry)="pool.retry()"></tohfa-customer-state>

      <p class="count-line"><strong>{{ selected().length }}</strong> {{ t('zones.ui.selectedMatch', { count: filtered().length }) }}</p>
      <div class="list-grid">
        <label *ngFor="let f of visible()" class="card choice" [class.selected]="selected().includes(f.id)">
          <input type="checkbox" class="check" [checked]="selected().includes(f.id)" (change)="toggle(f.id)" />
          <span class="spacer">
            <span class="row"><span class="name">{{ f.name }}</span><span [class]="verificationBadge(f.verification)">{{ valueLabel(f.verification) }}</span></span>
            <span class="meta">{{ t('zones.assign.registeredIn', { code: f.code, location: f.registeredLocation ?? dash }) }}</span>
            <span *ngIf="f.disabled" class="badge badge-err">{{ s['zones.ui.farmerAccountDisabled'] }}</span>
            <span *ngIf="!f.disabled && f.assignedZoneName" class="badge badge-warn">{{ t('zones.ui.alreadyAssignedTo', { zone: f.assignedZoneName }) }}</span>
            <span *ngIf="eligible(f)" class="badge badge-ok">{{ s['zones.ui.eligibleUnassigned'] }}</span>
          </span>
        </label>
      </div>
      <div *ngIf="remaining() > 0" class="btn-row">
        <button type="button" class="btn" (click)="limit.set(limit() + pageSize)">{{ t('zones.farmers.showMoreLeft', { count: remaining() }) }}</button>
      </div>

      <div class="btn-row">
        <button type="button" class="btn" (click)="store.go('assign_farmers', { from: store.from() })">{{ s['zones.ui.back'] }}</button>
        <button type="button" class="btn btn-primary" [disabled]="!canPreview()" (click)="step.set(2)">{{ s['zones.ui.previewAssignment'] }}</button>
      </div>
      <p *ngIf="!canPreview()" class="caption">{{ s['zones.ui.chooseATargetZoneTargetLocation'] }}</p>
    </ng-container>

    <ng-template #preview>
      <div class="card">
        <h2 class="section-title">{{ s['zones.ui.previewAssignment2'] }}</h2>
        <div class="kv"><span class="kv-label">{{ s['zones.ui.target'] }}</span><span class="kv-value">{{ targetZone()?.name ?? dash }} / {{ targetLocation()?.name ?? dash }}</span></div>
        <div class="kv"><span class="kv-label">{{ s['zones.ui.willBeAssigned'] }}</span><span class="kv-value">{{ selection().eligible.length }}</span></div>
        <div class="kv"><span class="kv-label">{{ s['zones.ui.willBeSkipped'] }}</span><span class="kv-value">{{ selection().skipped.length }}</span></div>
        <div *ngIf="selection().skipped.length > 0" class="alert-box">
          <p *ngFor="let f of selection().skipped.slice(0, 4)">
            {{ f.code }}: {{ f.disabled ? s['zones.ui.farmerAccountDisabled'] : t('zones.ui.alreadyAssignedTo', { zone: f.assignedZoneName ?? dash }) }}
          </p>
          <p *ngIf="selection().skipped.length > 4">{{ t('zones.ui.andMore', { count: selection().skipped.length - 4 }) }}</p>
        </div>
      </div>
      <div class="btn-row">
        <button type="button" class="btn" (click)="step.set(1)">{{ s['zones.ui.back'] }}</button>
        <button type="button" class="btn btn-primary" [disabled]="selection().eligible.length === 0" (click)="store.notifyUnavailable()">
          {{ s['zones.ui.confirmBulkAssignment'] }}
        </button>
      </div>
    </ng-template>
  `,
})
export class ZoneBulkAssignComponent extends ZoneViewBase {
  readonly pageSize = BULK_PAGE;
  readonly districts = ['All', 'Nilgiris'] as const;
  readonly verifications = ['All', 'Verified', 'Pending'] as const;
  readonly pool = this.store.allFarmers;
  readonly step = this.store.bulkStep;
  readonly targetZoneId = signal('');
  readonly targetLocationId = signal('');
  readonly filters = signal<BulkFilters>({ query: '', district: 'All', location: 'All', verification: 'All' });
  readonly selected = signal<string[]>([]);
  readonly limit = signal(BULK_PAGE);

  readonly activeZones = computed(() => this.store.zones().filter((z) => z.status === 'Active'));
  readonly targetZone = computed(() => this.activeZones().find((z) => z.id === this.targetZoneId()));
  readonly targetLocations = computed(() => this.locationsOf(this.targetZone()?.id ?? ''));
  readonly targetLocation = computed(() => this.targetLocations().find((l) => l.id === this.targetLocationId()));
  readonly catalog = computed<BulkFarmerItem[]>(() =>
    bulkCatalog(unassignedFarmers(this.pool.items()), bulkExistingFarmers(this.pool.items(), this.store.zones())),
  );
  readonly locationOptions = computed(() => regLocationOptions(this.catalog()));
  readonly filtered = computed(() => filterBulkFarmers(this.catalog(), this.filters()));
  readonly eligibleFiltered = computed(() => this.filtered().filter(isEligible));
  readonly visible = computed(() => this.filtered().slice(0, this.limit()));
  readonly remaining = computed(() => Math.max(0, this.filtered().length - this.visible().length));
  readonly selection = computed(() => bulkSelection(this.catalog(), this.selected()));
  readonly canPreview = computed(() => this.targetZone() !== undefined && this.targetLocation() !== undefined && this.selected().length > 0);
  readonly poolFailed = computed(() => this.pool.error() !== null && this.pool.items().length === 0);
  readonly poolError = computed(() => errorMessage(this.pool.error()));

  locationsOf(zoneId: string): LocationData[] {
    return NO_LOCATIONS.filter((l) => l.zoneId === zoneId);
  }

  eligible(f: BulkFarmerItem): boolean {
    return isEligible(f);
  }

  setFilter(patch: Partial<BulkFilters>): void {
    this.filters.update((f) => ({ ...f, ...patch }));
    this.limit.set(BULK_PAGE);
  }

  toggle(id: string): void {
    this.selected.update((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  selectEligible(): void {
    this.selected.update((prev) => Array.from(new Set([...prev, ...this.eligibleFiltered().map((f) => f.id)])));
  }
}
