/**
 * ZM-15 Zone Status & Deactivation (mobile view `zone_status_deactivation`): the zone's identity,
 * its dependencies (farmers assigned from the summary, locations — no source, the mapped warehouse,
 * the manager from GET /admin/zones/{id}, pending operations — no source), mobile's warning, and the
 * reason box. Deactivate / Reactivate / Archive are "Not available yet", exactly as on mobile (the
 * PATCH isActive route exists but mobile does not wire it; archive has no route).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { ERROR_STRINGS } from '../customers/customers.strings';
import { ZoneViewBase } from './zone-view-base';

@Component({
  selector: 'tohfa-zone-status',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <tohfa-customer-state *ngIf="store.selectedZone().id === ''; else found" kind="empty" icon="search_off" [title]="notFound"></tohfa-customer-state>
    <ng-template #found>
      <ng-container *ngIf="store.selectedZone() as z">
        <div class="grid-2">
          <div>
            <div class="card">
              <div class="row">
                <p class="name">{{ z.name }}</p>
                <span [class]="z.status === 'Active' ? 'badge badge-ok' : 'badge badge-warn'">{{ valueLabel(z.status) }}</span>
              </div>
              <p class="meta">{{ t('zones.fmt.codeOnlyLine', { code: z.code, shortCode: z.shortCode }) }}</p>
            </div>

            <h2 class="section-title">{{ s['zones.ui.dependencies'] }}</h2>
            <div class="card">
              <div class="kv">
                <span class="kv-label">{{ s['zones.ui.farmersAssigned'] }}</span>
                <span class="kv-value">
                  {{ figure(z.farmersCount) }}
                  <span class="muted">{{ z.status === 'Inactive' ? s['zones.status.frozen'] : s['zones.status.activeAssignments'] }}</span>
                </span>
              </div>
              <div class="kv"><span class="kv-label">{{ s['zones.ui.locations'] }}</span><span class="kv-value">{{ figure(z.locationsCount) }}</span></div>
              <div class="kv"><span class="kv-label">{{ s['zones.ui.activeWarehouseMappings'] }}</span><span class="kv-value">{{ figure(z.warehousesCount) }}</span></div>
              <div class="kv">
                <span class="kv-label">{{ s['zones.ui.zoneManager'] }}</span>
                <span class="kv-value">{{ !z.managerLoaded ? dash : (z.manager ?? s['zones.manager.none']) }}</span>
              </div>
              <div class="kv"><span class="kv-label">{{ s['zones.ui.pendingOperations'] }}</span><span class="kv-value">{{ dash }}</span></div>
            </div>
          </div>

          <div>
            <div class="alert-box"><p>{{ warning() }}</p></div>
            <div class="card">
              <label class="field">
                <span class="label">{{ s['zones.ui.reason'] }} *</span>
                <textarea class="input" rows="3" [placeholder]="s['zones.ui.enterReasonForStatusChange']" [(ngModel)]="reason"></textarea>
                <span class="caption">{{ s['zones.ui.atLeast5CharactersRecordedIn'] }}</span>
              </label>
              <div class="btn-row">
                <button *ngIf="z.status === 'Active'" type="button" class="btn btn-danger" (click)="store.notifyUnavailable()">{{ s['zones.ui.deactivateZone'] }}</button>
                <ng-container *ngIf="z.status !== 'Active'">
                  <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">{{ s['zones.ui.reactivateZone'] }}</button>
                  <button type="button" class="btn btn-danger" (click)="store.notifyUnavailable()">{{ s['zones.ui.archiveZone'] }}</button>
                </ng-container>
              </div>
            </div>
          </div>
        </div>
      </ng-container>
    </ng-template>
  `,
})
export class ZoneStatusComponent extends ZoneViewBase {
  readonly notFound = ERROR_STRINGS['NOT_FOUND'] ?? '';
  reason = '';

  readonly warning = computed(() => {
    const count = this.store.selectedZone().farmersCount;
    if (count === null) return this.s['zones.status.warningUnknown'];
    return count > 0 ? this.t('zones.status.warningFarmers', { count }) : this.s['zones.status.warningNone'];
  });
}
