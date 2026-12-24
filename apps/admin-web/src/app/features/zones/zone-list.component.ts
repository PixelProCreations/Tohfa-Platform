/**
 * ZM-02 Zone List (mobile view `list`): search (name, code, short code), status filter, and the
 * three filters mobile draws without data behind them (District, Farmer count, Warehouse
 * availability) drawn inert. Each zone card opens Zone Details; its "…" opens the mobile action sheet
 * (View Details, Edit Zone, Manage Locations, Assign Farmers, View Reports, Deactivate / Zone Status,
 * Close). Edit Zone is offered only with zone.manage.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { ZoneViewBase } from './zone-view-base';
import { filterZones, type ZoneData } from './zones.logic';

type StatusFilter = 'All' | 'Active' | 'Inactive';

@Component({
  selector: 'tohfa-zone-list',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  styles: [
    `
      .menu-overlay {
        position: fixed;
        inset: 0;
        background: color-mix(in srgb, var(--tohfa-neutral-950) 45%, transparent);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
      }
      .menu {
        background: var(--tohfa-surface);
        border-radius: var(--r-dialog);
        box-shadow: var(--shadow-dialog);
        padding: var(--space-20);
        width: min(380px, 92vw);
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
      }
      .list-toolbar-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-12);
        margin-top: var(--space-14);
        padding-top: var(--space-12);
        border-top: 1px solid var(--tohfa-divider);
      }

      .toolbar-actions {
        display: inline-flex;
        align-items: center;
        gap: var(--space-10);
        flex-wrap: wrap;
      }

      .zone-name-cell {
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        display: block;
      }

      .zone-code-cell {
        font-size: 11.5px;
        color: var(--tohfa-slate);
        display: block;
      }

      .row-actions {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        justify-content: flex-end;
      }

      .icon-btn {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: 8px;
        width: 32px;
        height: 32px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: var(--tohfa-slate);
        padding: 0;
      }

      .icon-btn:hover {
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
    `,
  ],
  template: `
    <div class="card">
      <div class="filters">
        <label class="field">
          <span class="label">{{ s['zones.ui.searchZones'] }}</span>
          <input class="input" type="search" [placeholder]="s['zones.ui.searchZones']" [ngModel]="query()" (ngModelChange)="query.set($event)" />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.status'] }}</span>
          <select class="select" [ngModel]="status()" (ngModelChange)="status.set($event)">
            <option *ngFor="let o of statuses" [ngValue]="o">{{ valueLabel(o) }}</option>
          </select>
        </label>
        <!-- The zone list carries no district / farmer-count / warehouse filter on mobile: drawn, inert. -->
        <div class="field">
          <span class="label">{{ s['zones.ui.district'] }}</span>
          <span class="fake-select">{{ dash }}</span>
        </div>
        <div class="field">
          <span class="label">{{ s['zones.ui.farmerCount'] }}</span>
          <span class="fake-select">{{ s['zones.ui.any'] }}</span>
        </div>
        <div class="field">
          <span class="label">{{ s['zones.ui.warehouseAvailability'] }}</span>
          <span class="fake-select">{{ s['zones.ui.any'] }}</span>
        </div>
      </div>

      <div class="list-toolbar-foot">
        <p class="count-line" style="margin: 0;">{{ t('zones.fmt.resultsCount', { shown: filtered().length, total: store.zones().length }) }}</p>

        <div class="toolbar-actions">
          <div class="zm-view-switch" role="group" aria-label="Layout view">
            <button type="button" class="zm-view-btn" [class.active]="viewMode() === 'table'" (click)="viewMode.set('table')">
              <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">table_rows</span>
              <span>Table</span>
            </button>
            <button type="button" class="zm-view-btn" [class.active]="viewMode() === 'cards'" (click)="viewMode.set('cards')">
              <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">grid_view</span>
              <span>Cards</span>
            </button>
          </div>
          <button type="button" class="btn" (click)="clear()">{{ s['zones.ui.clearFilters'] }}</button>
          <button type="button" class="btn btn-primary" (click)="store.go('add_zone')">
            <span class="material-symbols-outlined" style="font-size: 18px;" aria-hidden="true">add</span>
            <span>{{ s['zones.ui.title.addZone'] }}</span>
          </button>
        </div>
      </div>
    </div>

    <div style="margin-top: var(--space-14);">
      <tohfa-customer-state
        *ngIf="store.zones().length === 0"
        kind="empty"
        icon="location_off"
        [title]="s['zones.empty.title']"
        [subtitle]="s['zones.empty.subtitle']"
      ></tohfa-customer-state>

      <!-- Structured Table View (default) -->
      <div *ngIf="filtered().length > 0 && viewMode() === 'table'" class="zm-table-card">
        <div class="zm-table-scroll">
          <table class="zm-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Zone</th>
                <th>District</th>
                <th>Locations</th>
                <th>Farmers</th>
                <th>Warehouses</th>
                <th>Created</th>
                <th>Status</th>
                <th style="text-align: right;">Actions</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let z of filtered(); let idx = index">
                <td style="color: var(--tohfa-slate); font-weight: var(--fw-semi); width: 44px;">{{ idx + 1 }}</td>
                <td>
                  <span class="zone-name-cell">{{ z.name }}</span>
                  <span class="zone-code-cell">{{ z.code }} · {{ z.shortCode }}</span>
                </td>
                <td style="color: var(--tohfa-slate);">{{ z.district ?? dash }}</td>
                <td>{{ figure(z.locationsCount) }}</td>
                <td>{{ figure(z.farmersCount) }}</td>
                <td>{{ figure(z.warehousesCount) }}</td>
                <td style="color: var(--tohfa-slate); white-space: nowrap;">{{ z.createdDate ?? dash }}</td>
                <td><span [class]="statusBadge(z.status)">{{ valueLabel(z.status) }}</span></td>
                <td style="text-align: right;">
                  <div class="row-actions">
                    <button type="button" class="zm-action-btn" (click)="open(z)">
                      <span>{{ s['zones.ui.viewDetails'] }}</span>
                    </button>
                    <button
                      type="button"
                      class="icon-btn"
                      [attr.aria-label]="t('zones.ui.actionsFor', { zone: z.name })"
                      (click)="menu.set(z)"
                    >
                      <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                    </button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Cards View -->
      <div *ngIf="filtered().length > 0 && viewMode() === 'cards'" class="list-grid">
        <div
          *ngFor="let z of filtered()"
          class="card item-card"
          role="button"
          tabindex="0"
          (click)="open(z)"
          (keydown.enter)="open(z)"
        >
          <div class="row-between">
            <div class="row">
              <p class="name">{{ z.name }}</p>
              <span [class]="statusBadge(z.status)">{{ valueLabel(z.status) }}</span>
            </div>
            <button type="button" class="icon-btn" [attr.aria-label]="t('zones.ui.actionsFor', { zone: z.name })" (click)="$event.stopPropagation(); menu.set(z)">
              <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
            </button>
          </div>
          <p class="meta">{{ t('zones.fmt.codeLine', { code: z.code, shortCode: z.shortCode, district: z.district ?? dash }) }}</p>
          <p class="meta">
            {{ t('zones.fmt.statsLine', { locations: figure(z.locationsCount), farmers: figure(z.farmersCount), warehouses: figure(z.warehousesCount) }) }}
          </p>
          <p class="meta">{{ t('zones.fmt.createdLine', { date: z.createdDate ?? dash }) }}</p>
        </div>
      </div>
    </div>

    <div *ngIf="menu() as m" class="menu-overlay" (click)="menu.set(null)">
      <div class="menu" role="dialog" aria-modal="true" [attr.aria-label]="m.name" (click)="$event.stopPropagation()">
        <p class="name">{{ m.name }}</p>
        <p class="meta">{{ m.code }} · {{ m.shortCode }}</p>
        <button type="button" class="btn" (click)="act(m, 'details')">{{ s['zones.ui.viewDetails'] }}</button>
        <button *ngIf="store.canManage" type="button" class="btn" (click)="act(m, 'edit')">{{ s['zones.ui.title.editZone'] }}</button>
        <button type="button" class="btn" (click)="act(m, 'locations')">{{ s['zones.ui.manageLocations'] }}</button>
        <button type="button" class="btn" (click)="act(m, 'assign')">{{ s['zones.ui.title.assignFarmers'] }}</button>
        <button type="button" class="btn" (click)="act(m, 'reports')">{{ s['zones.ui.viewReports'] }}</button>
        <button type="button" class="btn" [class.btn-danger]="m.status === 'Active'" (click)="act(m, 'status')">
          {{ m.status === 'Active' ? s['zones.ui.deactivateZone'] : s['zones.ui.zoneStatusAction'] }}
        </button>
        <button type="button" class="btn" (click)="menu.set(null)">{{ s['zones.ui.close'] }}</button>
      </div>
    </div>
  `,
})
export class ZoneListComponent extends ZoneViewBase {
  readonly statuses: readonly StatusFilter[] = ['All', 'Active', 'Inactive'];
  readonly viewMode = signal<'table' | 'cards'>('table');
  readonly query = signal('');
  readonly status = signal<StatusFilter>('All');
  readonly menu = signal<ZoneData | null>(null);
  readonly filtered = computed(() => filterZones(this.store.zones(), this.query(), this.status()));

  clear(): void {
    this.query.set('');
    this.status.set('All');
  }

  open(z: ZoneData): void {
    this.store.go('details', { zone: z.id });
  }

  act(z: ZoneData, action: 'details' | 'edit' | 'locations' | 'assign' | 'reports' | 'status'): void {
    this.menu.set(null);
    switch (action) {
      case 'details':
        this.store.go('details', { zone: z.id });
        return;
      case 'edit':
        this.store.go('edit_zone', { zone: z.id });
        return;
      case 'locations':
        this.store.go('location_management', { zone: z.id });
        return;
      case 'assign':
        this.store.assignZoneId.set(z.id);
        this.store.assignStep.set(1);
        this.store.go('assign_farmers', { zone: z.id, from: 'list' });
        return;
      case 'reports':
        this.store.reportZone.set(z.id);
        this.store.go('zone_reports', { zone: z.id });
        return;
      case 'status':
        this.store.go('zone_status_deactivation', { zone: z.id, from: 'list' });
        return;
    }
  }
}
