/**
 * ZM-12 Farmer Zone Transfer (mobile view `farmer_transfer`), opened from a farmer card's
 * "Transfer Zone". Confirm Transfer sends
 *   POST /admin/zones/{farmer's zone}/transfer-farmers  {targetZoneId, farmerIds: [farmer], reason}
 * (zone.manage, BR-240), with mobile's reason minimum (5 characters) and a farmer required; on
 * success it returns to the Zone Farmer List, as on mobile.
 *
 * One deliberate difference, reported: mobile shows "New zone" as the dash and sends the zone picked
 * in the Warehouses tab (by default the farmer's own zone, which the server refuses with "Target zone
 * must differ"). Here "New zone" is a picker of the other ACTIVE zones (zones.logic transferTargets),
 * so the one write this screen makes can succeed. "New location", the farmer search and Recent
 * transfers have no source and stay as mobile draws them (dash / "Not available yet").
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ERROR_STRINGS } from '../customers/customers.strings';
import { ZoneViewBase } from './zone-view-base';
import { findZone, transferBody, transferTargets } from './zones.logic';

@Component({
  selector: 'tohfa-zone-transfer',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <tohfa-customer-state *ngIf="!store.canManage; else form" kind="empty" icon="lock" [title]="forbidden"></tohfa-customer-state>

    <ng-template #form>
      <div class="grid-2">
        <div>
          <div class="card">
            <label class="field">
              <span class="label">{{ s['zones.ui.findAFarmer'] }}</span>
              <input class="input" type="search" [(ngModel)]="search" />
            </label>
            <button type="button" class="btn btn-block" (click)="store.notifyUnavailable()">{{ s['zones.ui.search'] }}</button>
          </div>

          <div class="card">
            <h2 class="section-title">{{ s['zones.ui.reviewTransfer'] }}</h2>
            <div class="kv">
              <span class="kv-label">{{ s['zones.ui.farmer'] }}</span>
              <span class="kv-value">{{ farmer() === null ? dash : t('zones.transfer.farmerLine', { name: farmer()?.name ?? '', code: farmer()?.code ?? '' }) }}</span>
            </div>
            <div class="kv">
              <span class="kv-label">{{ s['zones.ui.currentZoneLocation'] }}</span>
              <span class="kv-value">{{ t('zones.transfer.currentLine', { zone: currentZoneName(), location: farmer()?.location ?? dash }) }}</span>
            </div>
            <label class="field" style="margin-top: var(--space-10)">
              <span class="label">{{ s['zones.ui.newZone'] }}</span>
              <select class="select" [disabled]="farmer() === null" [ngModel]="targetZoneId()" (ngModelChange)="targetZoneId.set($event)">
                <option [ngValue]="''" disabled>{{ s['zones.ui.chooseZone'] }}</option>
                <option *ngFor="let z of targets()" [ngValue]="z.id">{{ label(z) }}</option>
              </select>
            </label>
            <div class="kv">
              <span class="kv-label">{{ s['zones.ui.newLocation'] }}</span>
              <span class="kv-value">{{ dash }}</span>
            </div>
            <label class="field" style="margin-top: var(--space-10)">
              <span class="label">{{ s['zones.ui.reasonForTransfer'] }}</span>
              <textarea class="input" rows="3" [ngModel]="reason()" (ngModelChange)="reason.set($event)"></textarea>
              <span class="caption">{{ s['zones.ui.atLeast5Characters'] }}</span>
            </label>
          </div>

          <div class="btn-row">
            <button type="button" class="btn" (click)="cancel()">{{ s['zones.ui.cancel'] }}</button>
            <button type="button" class="btn btn-primary" [disabled]="saving() || body() === null" (click)="confirm()">{{ s['zones.ui.confirmTransfer'] }}</button>
          </div>
        </div>

        <div>
          <h2 class="section-title">{{ s['zones.ui.recentTransfers'] }}</h2>
          <div class="card"><p class="muted">{{ dash }}</p></div>
        </div>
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
export class ZoneTransferComponent extends ZoneViewBase {
  readonly forbidden = ERROR_STRINGS['FORBIDDEN'] ?? '';
  readonly farmer = this.store.transferFarmer;
  readonly targetZoneId = signal('');
  readonly reason = signal('');
  readonly saving = signal(false);
  search = '';

  readonly currentZoneName = computed(() => findZone(this.store.zones(), this.farmer()?.zoneId)?.name ?? this.dash);
  readonly targets = computed(() => transferTargets(this.store.zones(), this.farmer()?.zoneId));
  readonly body = computed(() => transferBody(this.farmer(), this.targetZoneId(), this.reason()));

  cancel(): void {
    this.store.go('farmer_list');
  }

  confirm(): void {
    const farmer = this.farmer();
    const body = this.body();
    if (this.saving() || farmer === null || body === null) return;
    const source = farmer.zoneId;
    this.saving.set(true);
    this.store.transfer(source, body).subscribe({
      next: () => {
        this.saving.set(false);
        this.store.transferFarmer.set(null);
        this.store.refreshAfterWrite(source);
        this.store.go('farmer_list', { zone: source });
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.store.notice.set({ title: this.s['zones.ui.title.farmerTransfer'], body: errorMessage(err) });
      },
    });
  }
}
