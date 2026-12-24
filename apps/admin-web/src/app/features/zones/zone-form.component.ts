/**
 * ZM-04 Add New Zone (`add_zone`) and ZM-05 Edit Zone (`edit_zone`), as on mobile.
 *
 * Add Zone is a stub on mobile (its form collects district, manager, image and draft, which
 * POST /admin/zones refuses), so Save Zone and Save as Draft are "Not available yet" here too.
 *
 * Edit Zone saves through PATCH /admin/zones/{id} (zone.manage, BR-240): only the name and
 * description the admin changed (zones.logic zoneEditChanges); nothing changed sends no request.
 * The code, manager and contact boxes are drawn as on mobile but never sent (the route does not
 * edit them); status changes go through Zone Status. A 409 reads as mobile's conflict text.
 * Without zone.manage the form is not drawn: the server would refuse the PATCH anyway.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input, type OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { errorMessage } from '../customers/customers.logic';
import { ERROR_STRINGS } from '../customers/customers.strings';
import { ZoneViewBase } from './zone-view-base';
import { NO_LOCATIONS, suggestZoneCode, zoneEditChanges, type ZoneEditFields } from './zones.logic';

@Component({
  selector: 'tohfa-zone-form',
  standalone: true,
  imports: [CommonModule, FormsModule, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <tohfa-customer-state *ngIf="mode === 'edit' && !store.canManage" kind="empty" icon="lock" [title]="forbidden"></tohfa-customer-state>

    <ng-container *ngIf="mode === 'add' || store.canManage">
      <div class="grid-2" style="align-items: start;">
        <!-- Left column: Zone Identity & Basic Details -->
        <section class="zm-panel">
          <div class="zm-panel-head">
            <h2>Zone Information</h2>
          </div>
          <div class="zm-panel-body">
            <label class="field">
              <span class="label">{{ s['zones.ui.zoneName'] }}</span>
              <input class="input" [placeholder]="s['zones.ui.zoneName2']" [(ngModel)]="name" />
            </label>
            <label class="field">
              <span class="label">{{ s['zones.ui.zoneCode'] }}</span>
              <input class="input" maxlength="5" [placeholder]="s['zones.ui.zoneCode2']" [ngModel]="code" (ngModelChange)="code = $event.toUpperCase()" />
              <span *ngIf="mode === 'add'" class="caption">
                {{ s['zones.ui.2To5CapitalLetters'] }}
                <button type="button" class="link-btn" (click)="suggest()">{{ s['zones.ui.suggestFromTheName'] }}</button>
              </span>
              <span *ngIf="mode === 'edit'" class="caption">{{ s['zones.ui.changingTheNameOrCodeDoes'] }}</span>
            </label>
            <div *ngIf="mode === 'add'" class="field">
              <span class="label">{{ s['zones.ui.district2'] }}</span>
              <span class="fake-select">{{ dash }}</span>
            </div>
            <label class="field">
              <span class="label">{{ s['zones.ui.zoneDescription'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
              <textarea class="input" rows="3" [(ngModel)]="description"></textarea>
            </label>
            <ng-container *ngIf="mode === 'edit'">
              <!-- No endpoint assigns a manager: the box shows the current one and does nothing. -->
              <div class="field">
                <span class="label">{{ s['zones.ui.zoneManager'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
                <span class="fake-select">{{ store.selectedZone().manager ?? s['zones.manager.none'] }}</span>
              </div>
              <label class="field">
                <span class="label">{{ s['zones.ui.contactNumber'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
                <input class="input" type="tel" [ngModel]="contactValue()" (ngModelChange)="contact.set($event)" />
              </label>
              <div class="kv">
                <span class="kv-label">{{ s['zones.ui.status'] }}</span>
                <span [class]="statusBadge(store.selectedZone().status)">{{ valueLabel(store.selectedZone().status) }}</span>
              </div>
              <p class="caption">{{ s['zones.ui.statusChangesDeactivateReactivateArchiveGo'] }}</p>
              <button type="button" class="link-btn" style="margin-top: var(--space-8);" (click)="store.go('zone_status_deactivation', { from: 'edit_zone' })">
                {{ s['zones.ui.openZoneStatusDeactivation'] }}
              </button>
            </ng-container>
          </div>
        </section>

        <!-- Right column on ADD MODE: Manager, Contact, Image & Status -->
        <section *ngIf="mode === 'add'" class="zm-panel">
          <div class="zm-panel-head">
            <h2>Assignment &amp; Status</h2>
          </div>
          <div class="zm-panel-body">
            <div class="field">
              <span class="label">{{ s['zones.ui.zoneManager'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
              <span class="fake-select">{{ s['zones.manager.none'] }}</span>
              <span class="caption">{{ s['zones.ui.aFarmerAdminAccountEachFarmer'] }}</span>
            </div>
            <label class="field">
              <span class="label">{{ s['zones.ui.contactNumber'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
              <input class="input" type="tel" [ngModel]="contactValue()" (ngModelChange)="contact.set($event)" />
            </label>
            <div class="field">
              <span class="label">{{ s['zones.ui.zoneImage'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
              <span class="fake-select">{{ s['zones.ui.noImage'] }}</span>
            </div>
            <label class="field">
              <span class="label">{{ s['zones.ui.zoneStatus'] }}</span>
              <select class="select" [(ngModel)]="status">
                <option *ngFor="let o of statuses" [ngValue]="o">{{ valueLabel(o) }}</option>
              </select>
              <span class="caption">{{ s['zones.ui.saveAsDraftIgnoresThisAnd'] }}</span>
            </label>
          </div>
        </section>

        <!-- Right column on EDIT MODE: Assigned Locations & Change History -->
        <div *ngIf="mode === 'edit'" class="stack">
          <section class="zm-panel">
            <div class="zm-panel-head">
              <h2>{{ t('zones.edit.assignedLocations', { count: assignedLocations.length }) }}</h2>
            </div>
            <div class="zm-panel-body">
              <div *ngFor="let loc of assignedLocations" class="row-between" style="padding: var(--space-8) 0;">
                <span>
                  <p class="name">{{ loc.name }}</p>
                  <p class="meta">{{ t('zones.ui.locationCodeFarmers', { code: loc.code, count: loc.farmersCount }) }}</p>
                </span>
                <button type="button" class="btn btn-danger" (click)="store.notifyUnavailable()">{{ s['zones.ui.remove'] }}</button>
              </div>
              <div class="btn-row start" style="margin-top: var(--space-8);">
                <button type="button" class="btn" (click)="store.go('location_management')">{{ s['zones.ui.addExistingLocation'] }}</button>
                <button type="button" class="btn" (click)="store.go('add_location', { from: 'edit_zone' })">{{ s['zones.ui.addNewLocation'] }}</button>
              </div>
            </div>
          </section>

          <section class="zm-panel">
            <div class="zm-panel-head">
              <h2>{{ s['zones.ui.changeHistory'] }}</h2>
            </div>
            <div class="zm-panel-body">
              <p class="meta" style="margin-top: 0;">{{ store.selectedZone().createdDate ?? dash }}</p>
              <p style="margin: var(--space-6) 0 0;">{{ s['zones.history.created'] }} · <strong>{{ dash }}</strong></p>
            </div>
          </section>
        </div>
      </div>

      <div class="card btn-row" style="margin-top: var(--space-16);">
        <ng-container *ngIf="mode === 'add'">
          <button type="button" class="btn" (click)="store.go('list')">{{ s['zones.ui.cancel'] }}</button>
          <button type="button" class="btn" (click)="store.notifyUnavailable()">{{ s['zones.ui.saveAsDraft'] }}</button>
          <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">{{ s['zones.ui.saveZone'] }}</button>
        </ng-container>
        <ng-container *ngIf="mode === 'edit'">
          <button type="button" class="btn" (click)="store.go('details')">{{ s['zones.ui.cancel'] }}</button>
          <button type="button" class="btn btn-primary" [disabled]="saving()" (click)="save()">{{ s['zones.ui.reviewChanges'] }}</button>
        </ng-container>
      </div>
    </ng-container>
  `,
})
export class ZoneFormComponent extends ZoneViewBase implements OnInit {
  @Input({ required: true }) mode: 'add' | 'edit' = 'add';

  readonly statuses = ['Active', 'Inactive'] as const;
  readonly assignedLocations = NO_LOCATIONS;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN'] ?? '';
  readonly saving = signal(false);
  readonly contact = signal<string | null>(null);
  readonly contactValue = computed(() => this.contact() ?? (this.mode === 'edit' ? (this.store.selectedZone().contact ?? '') : ''));
  name = '';
  code = '';
  description = '';
  status: 'Active' | 'Inactive' = 'Active';
  private baseline: ZoneEditFields | null = null;

  ngOnInit(): void {
    if (this.mode !== 'edit') return;
    const zone = this.store.selectedZone();
    if (zone.id === '') return;
    this.name = zone.name;
    this.code = zone.shortCode;
    this.description = zone.description ?? '';
    this.baseline = { name: zone.name, description: zone.description };
  }

  suggest(): void {
    const code = suggestZoneCode(this.name);
    if (code !== null) this.code = code;
  }

  /** PATCH /admin/zones/{id}: the changed name / description only. */
  save(): void {
    const zoneId = this.store.zoneId();
    if (this.saving() || zoneId === null || this.baseline === null) {
      if (this.baseline === null) this.store.notifyUnavailable();
      return;
    }
    const changes = zoneEditChanges(this.baseline, { name: this.name, description: this.description });
    if (changes === null) {
      this.store.notice.set({ title: this.s['zones.edit.noChanges'], body: null });
      return;
    }
    this.saving.set(true);
    this.store.update(zoneId, changes).subscribe({
      next: () => {
        this.saving.set(false);
        this.store.refreshAfterWrite(zoneId);
        this.store.go('details', { zone: zoneId });
      },
      error: (err: unknown) => {
        this.saving.set(false);
        this.store.notice.set({
          title: this.s['zones.edit.error.title'],
          // Mobile zoneSaveErrorKey: any 409 reads as the conflict text, every other failure as its problem code.
          body:
            (err as { problem?: { code?: unknown } } | null)?.problem?.code === 'CONFLICT'
              ? this.s['zones.edit.error.conflict']
              : errorMessage(err),
        });
      },
    });
  }
}
