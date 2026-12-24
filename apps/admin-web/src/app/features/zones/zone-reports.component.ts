/**
 * ZM-14 Zone-wise Reports (mobile view `zone_reports`). The Zone filter scopes every section
 * (zones.logic reportMetrics); the date and farmer status / farming type filters are drawn as on
 * mobile but, as there, change nothing (no source takes them). Export Report is "Not available yet".
 * Sections: farmers by zone (incl. no zone), active vs inactive (all zones only), verified vs pending,
 * farming type, and farm area & warehouse allocation; a figure with no source is the dash.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ZoneViewBase } from './zone-view-base';
import { farmingTypeLabel, findZone, reportMetrics, shareOfMax } from './zones.logic';

@Component({
  selector: 'tohfa-zone-reports',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./zones-shared.css'],
  template: `
    <div class="card" style="margin-bottom: var(--space-16);">
      <div class="filters">
        <label class="field">
          <span class="label">{{ s['zones.ui.dateFrom'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
          <input class="input" [placeholder]="s['zones.ui.ddMmYyyy']" [(ngModel)]="dateFrom" />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.dateTo'] }} <span class="optional">{{ s['zones.ui.optional'] }}</span></span>
          <input class="input" [placeholder]="s['zones.ui.ddMmYyyy']" [(ngModel)]="dateTo" />
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.zone'] }}</span>
          <select class="select" [ngModel]="store.reportZone()" (ngModelChange)="store.reportZone.set($event)">
            <option [ngValue]="''">{{ s['zones.report.allZones'] }}</option>
            <option *ngFor="let z of store.zones()" [ngValue]="z.id">{{ z.name }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.farmerStatus'] }}</span>
          <select class="select" [ngModel]="farmerStatus()" (ngModelChange)="farmerStatus.set($event)">
            <option *ngFor="let o of statuses" [ngValue]="o">{{ valueLabel(o) }}</option>
          </select>
        </label>
        <label class="field">
          <span class="label">{{ s['zones.ui.farmingType'] }}</span>
          <select class="select" [ngModel]="farmingType()" (ngModelChange)="farmingType.set($event)">
            <option *ngFor="let o of types" [ngValue]="o">{{ valueLabel(o) }}</option>
          </select>
        </label>
      </div>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" (click)="store.notifyUnavailable()">
          <span class="material-symbols-outlined" style="font-size: 17px;" aria-hidden="true">download</span>
          <span>{{ s['zones.ui.exportReport'] }}</span>
        </button>
      </div>
    </div>

    <div class="grid-2" style="align-items: start;">
      <div class="stack">
        <section class="zm-panel">
          <div class="zm-panel-head">
            <h2>{{ s['zones.ui.farmersByZoneInclNoZone'] }}</h2>
          </div>
          <div class="zm-panel-body">
            <div *ngFor="let r of report().farmersByZone" class="dist-row">
              <div class="row-between"><span>{{ r.name ?? s['zones.report.noZone'] }}</span><strong>{{ figure(r.count) }}</strong></div>
              <div class="bar-track"><div class="bar-fill" [style.width]="bar(r.count, zoneMax())"></div></div>
            </div>
          </div>
        </section>

        <section class="zm-panel">
          <div class="zm-panel-head">
            <h2>{{ s['zones.ui.farmingType'] }}</h2>
          </div>
          <div class="zm-panel-body">
            <div *ngFor="let r of report().farmingTypes" class="dist-row">
              <div class="row-between"><span>{{ typeText(r.type) }}</span><strong>{{ figure(r.count) }}</strong></div>
              <div class="bar-track"><div class="bar-fill" [style.width]="bar(r.count, typeMax())"></div></div>
            </div>
          </div>
        </section>
      </div>

      <div class="stack">
        <section class="zm-panel">
          <div class="zm-panel-head">
            <h2>{{ s['zones.ui.activeVsInactiveFarmers'] }}</h2>
          </div>
          <div class="zm-panel-body">
            <div class="kv"><span class="kv-label">{{ s['zones.ui.active'] }}</span><span class="kv-value">{{ figure(report().active) }}</span></div>
            <div class="kv"><span class="kv-label">{{ s['zones.ui.inactive'] }}</span><span class="kv-value">{{ figure(report().inactive) }}</span></div>
          </div>
        </section>

        <section class="zm-panel">
          <div class="zm-panel-head">
            <h2>{{ s['zones.ui.verifiedVsPending'] }}</h2>
          </div>
          <div class="zm-panel-body">
            <div class="kv"><span class="kv-label">{{ s['zones.ui.verified'] }}</span><span class="kv-value">{{ figure(report().verified) }}</span></div>
            <div class="kv"><span class="kv-label">{{ s['zones.ui.pending'] }}</span><span class="kv-value">{{ figure(report().pending) }}</span></div>
          </div>
        </section>

        <section class="zm-panel">
          <div class="zm-panel-head">
            <h2>{{ s['zones.ui.farmAreaWarehouseAllocation'] }}</h2>
          </div>
          <div class="zm-panel-body">
            <div class="kv"><span class="kv-label">{{ s['zones.ui.totalFarmArea'] }}</span><span class="kv-value">{{ figure(report().totalFarmAreaAcres) }}</span></div>
            <div class="kv">
              <span class="kv-label">{{ s['zones.ui.warehousesMapped'] }}</span>
              <span class="kv-value">{{ mappedText() }}</span>
            </div>
          </div>
        </section>
      </div>
    </div>
  `,
})
export class ZoneReportsComponent extends ZoneViewBase {
  readonly statuses = ['All', 'Active', 'Inactive'] as const;
  readonly types = ['All', 'Organic', 'Natural', 'Biodynamic'] as const;
  readonly farmerStatus = signal<string>('All');
  readonly farmingType = signal<string>('All');
  dateFrom = '';
  dateTo = '';

  readonly report = computed(() => {
    const zoneId = this.store.reportZone();
    const scoped = zoneId !== '' && findZone(this.store.zones(), zoneId) !== undefined ? zoneId : null;
    return reportMetrics(this.store.zonesReady() ? this.store.zones() : undefined, this.store.summary(), scoped);
  });
  readonly zoneMax = computed(() => Math.max(0, ...this.report().farmersByZone.map((r) => r.count ?? 0)));
  readonly typeMax = computed(() => Math.max(0, ...this.report().farmingTypes.map((r) => r.count ?? 0)));
  readonly mappedText = computed(() => {
    const r = this.report();
    return r.mappedZones === null || r.activeZoneCount === null ? this.dash : this.t('zones.report.mappedOf', { mapped: r.mappedZones, total: r.activeZoneCount });
  });

  bar(count: number | null, max: number): string {
    return shareOfMax(count, max);
  }

  /** The design's three types by their catalogue label, other free text cased, none as "not set". */
  typeText(type: string | null): string {
    const { known, label } = farmingTypeLabel(type);
    if (known !== null) return this.s[`zones.report.type.${known}`];
    return label ?? this.s['zones.report.type.notSet'];
  }
}
