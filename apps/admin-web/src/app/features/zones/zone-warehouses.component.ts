/**
 * ZM-13 Zone Warehouse Mapping (mobile view `warehouse_mapping`, also the Zone Details
 * "Warehouses" tab): the zone's one mapped warehouse by name (GET /admin/zones), with code and
 * type from GET /warehouses when that read is available; the "since" date has no source (the dash).
 * Turn off mapping and Add Mapping are "not available", as on mobile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ZoneViewBase } from './zone-view-base';
import { findZone, warehouseMappingsFor } from './zones.logic';

@Component({
  selector: 'tohfa-zone-warehouses',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <div class="card">
      <label class="field">
        <span class="label">{{ s['zones.ui.zone'] }}</span>
        <select class="select" [ngModel]="store.zoneId()" (ngModelChange)="selectZone($event)">
          <option *ngIf="store.zoneId() === null" [ngValue]="null">{{ dash }}</option>
          <option *ngFor="let z of store.zones()" [ngValue]="z.id">{{ label(z) }}</option>
        </select>
      </label>
    </div>

    <div *ngIf="mappings().length === 0" class="card"><p class="muted">{{ s['zones.warehouse.noneMapped'] }}</p></div>
    <div *ngFor="let w of mappings()" class="card">
      <div class="row-between">
        <p class="name">{{ w.name }}</p>
        <span [class]="statusBadge(w.status)">{{ valueLabel(w.status) }}</span>
      </div>
      <p class="meta">
        {{ t('zones.warehouse.subtitle', { code: w.code === '' ? dash : w.code, type: store.warehouses() === undefined ? dash : w.type, since: dash }) }}
      </p>
      <div class="btn-row">
        <button type="button" class="btn btn-danger" (click)="store.notifyUnavailable()">{{ s['zones.ui.turnOffMapping'] }}</button>
      </div>
    </div>

    <div class="btn-row">
      <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">{{ s['zones.ui.addMapping'] }}</button>
    </div>
  `,
})
export class ZoneWarehousesComponent extends ZoneViewBase {
  readonly mappings = computed(() => warehouseMappingsFor(findZone(this.store.zones(), this.store.zoneId()), this.store.warehouses()));
}
