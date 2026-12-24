/**
 * ZM-06 Location Management (mobile view `location_management`, also the Zone Details "Locations"
 * tab) and ZM-07 Add Location (`add_location`). The API has no location resource, so — exactly as
 * on mobile — the list is always empty ("No locations are available…"), the filters only filter that
 * empty list, and Save Location is "not available". The Add Location map is a schematic: a click
 * marks a pin and unlocks the latitude / longitude boxes for the admin to type; nothing is sent.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ZoneViewBase } from './zone-view-base';
import { NO_LOCATIONS, findZone, zoneBackTarget, type LocationData } from './zones.logic';

type LocType = 'Village' | 'Town' | 'Locality';

@Component({
  selector: 'tohfa-zone-locations',
  standalone: true,
  imports: [CommonModule, FormsModule],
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
          <span class="label">{{ s['zones.ui.searchLocations'] }}</span>
          <input class="input" type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.type'] }}</span>
          <select class="select" [ngModel]="type()" (ngModelChange)="type.set($event)">
            <option *ngFor="let o of types" [ngValue]="o">{{ valueLabel(o) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.status'] }}</span>
          <select class="select" [ngModel]="status()" (ngModelChange)="status.set($event)">
            <option *ngFor="let o of statuses" [ngValue]="o">{{ valueLabel(o) }}</option>
          </select>
        </label>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" (click)="addLocation()">{{ s['zones.ui.title.addLocation'] }}</button>
      </div>
    </div>

    <p class="count-line">{{ t('zones.locations.countLine', { shown: filtered().length, total: zoneLocations().length, zone: zoneName() }) }}</p>
    <div *ngIf="zoneLocations().length === 0" class="card"><p class="muted">{{ s['zones.locations.empty'] }}</p></div>
    <div class="list-grid">
      <div *ngFor="let loc of filtered()" class="card">
        <div class="row-between">
          <p class="name">{{ loc.name }}</p>
          <span [class]="statusBadge(loc.status)">{{ valueLabel(loc.status) }}</span>
        </div>
        <p class="meta">{{ loc.type }} · {{ loc.district }}</p>
        <p class="meta">{{ t('zones.ui.locationPinLine', { pin: loc.pinCode, count: loc.farmersCount }) }}</p>
        <div class="btn-row">
          <button type="button" class="btn" (click)="addLocation()">{{ s['zones.ui.edit'] }}</button>
          <button type="button" class="btn" (click)="store.notifyUnavailable()">
            {{ loc.status === 'Active' ? s['zones.ui.deactivate'] : s['zones.ui.activate'] }}
          </button>
        </div>
      </div>
    </div>
  `,
})
export class ZoneLocationsComponent extends ZoneViewBase {
  readonly types = ['All', 'Town', 'Village', 'Locality'] as const;
  readonly statuses = ['All', 'Active', 'Inactive'] as const;
  readonly query = signal('');
  readonly type = signal<string>('All');
  readonly status = signal<string>('All');
  readonly zoneName = computed(() => findZone(this.store.zones(), this.store.zoneId())?.name || this.dash);
  readonly zoneLocations = computed<LocationData[]>(() => NO_LOCATIONS.filter((l) => l.zoneId === this.store.zoneId()));
  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.zoneLocations().filter(
      (loc) =>
        (!q || loc.name.toLowerCase().includes(q) || loc.code.toLowerCase().includes(q) || loc.pinCode.includes(q)) &&
        (this.type() === 'All' || loc.type === this.type()) &&
        (this.status() === 'All' || loc.status === this.status()),
    );
  });

  addLocation(): void {
    this.store.go('add_location', { from: 'location_management' });
  }
}

@Component({
  selector: 'tohfa-zone-add-location',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  styles: [
    `
      .schematic {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-8);
        width: 100%;
        min-height: 160px;
        margin: var(--space-8) 0;
        border: 1px dashed var(--tohfa-border);
        border-radius: var(--r-md);
        background: var(--ok-bg);
        color: var(--tohfa-slate);
        font: inherit;
        cursor: crosshair;
      }
      .pin {
        width: 12px;
        height: 12px;
        border-radius: var(--r-circle);
        background: var(--tohfa-primary);
      }
    `,
  ],
  template: `
    <div class="grid-2">
      <div class="card">
        <label class="field">
          <span class="label">{{ s['zones.ui.zone2'] }}</span>
          <select class="select" [ngModel]="zone()" (ngModelChange)="zone.set($event)">
            <option *ngFor="let z of store.zones()" [ngValue]="z.id">{{ label(z) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.locationName'] }}</span>
          <input class="input" [(ngModel)]="name" />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.locationType'] }}</span>
          <select class="select" [(ngModel)]="type">
            <option *ngFor="let o of types" [ngValue]="o">{{ valueLabel(o) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.district'] }}</span>
          <input class="input" [value]="dash" readonly />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.talukBlock'] }}</span>
          <input class="input" [(ngModel)]="taluk" />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.pinCode'] }}</span>
          <input class="input" inputmode="numeric" maxlength="6" [(ngModel)]="pin" />
        </label>
      </div>

      <div>
        <h2 class="section-title">{{ s['zones.ui.mapLocation'] }}</h2>
        <div class="card">
          <label class="field">
            <span class="label">{{ s['zones.ui.searchAPlace'] }}</span>
            <input class="input" [(ngModel)]="place" />
          </label>
          <!-- A schematic has no coordinates: the pin is marked, the fields stay for the admin to type. -->
          <button type="button" class="schematic" (click)="pinDropped.set(true)">
            <ng-container *ngIf="pinDropped(); else noPin"><span class="pin"></span>{{ s['zones.map.pinDropped'] }}</ng-container>
            <ng-template #noPin>{{ s['zones.ui.schematicMapTapToDropA'] }}</ng-template>
          </button>
          <div class="grid-2">
            <label class="field">
              <span class="label">{{ s['zones.ui.latitude'] }}</span>
              <input class="input" inputmode="decimal" [placeholder]="s['zones.ui.fromThePin']" [disabled]="!pinDropped()" [(ngModel)]="lat" />
            </label>
            <label class="field">
              <span class="label">{{ s['zones.ui.longitude'] }}</span>
              <input class="input" inputmode="decimal" [placeholder]="s['zones.ui.fromThePin']" [disabled]="!pinDropped()" [(ngModel)]="lng" />
            </label>
          </div>
        </div>
        <div class="card">
          <label class="field">
            <span class="label">{{ s['zones.ui.status'] }}</span>
            <select class="select" [(ngModel)]="status">
              <option *ngFor="let o of statuses" [ngValue]="o">{{ valueLabel(o) }}</option>
            </select>
          </label>
          <label class="field">
            <span class="label">{{ s['zones.ui.notesOptional'] }}</span>
            <textarea class="input" rows="3" [(ngModel)]="notes"></textarea>
          </label>
        </div>
      </div>
    </div>

    <div class="btn-row">
      <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">{{ s['zones.ui.saveLocation'] }}</button>
      <button type="button" class="btn" (click)="cancel()">{{ s['zones.ui.cancel'] }}</button>
    </div>
  `,
})
export class ZoneAddLocationComponent extends ZoneViewBase {
  readonly types: readonly LocType[] = ['Village', 'Town', 'Locality'];
  readonly statuses = ['Active', 'Inactive'] as const;
  readonly zone = signal<string | null>(this.store.zoneId());
  readonly pinDropped = signal(false);
  name = '';
  type: LocType = 'Village';
  taluk = '';
  pin = '';
  place = '';
  lat = '';
  lng = '';
  status: 'Active' | 'Inactive' = 'Active';
  notes = '';

  cancel(): void {
    const target = zoneBackTarget('add_location', this.store.from()) ?? 'location_management';
    this.store.go(target);
  }
}
