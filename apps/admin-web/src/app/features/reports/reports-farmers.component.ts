/**
 * Farmer Performance (mobile FarmerPerformanceReportScreen). On mobile the period pills change nothing but a title and
 * Export / Share are disabled: all are drawn disabled here.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { reduce } from 'rxjs';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { Resource } from '../produce/produce.resource';
import { ZonesService } from '../zones/zones.service';
import { FARMER_CLUSTERS, clusterLabel, farmerRows, farmersKpis, type FarmerRow } from './reports-farmers.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { rt } from './reports.strings';
import type { FarmerCounts, FarmerDto } from './reports.types';

@Component({
  selector: 'tohfa-rp-farmers',
  standalone: true,
  imports: [...RP_PARTS, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.farmers.title')" [subtitle]="t('reports.web.farmers.subtitle')">
      <button type="button" class="btn" disabled data-testid="reports.farmers.export" [title]="unavailable">{{ t('reports.web.export') }}</button>
      <button type="button" class="btn" disabled data-testid="reports.farmers.share" [title]="unavailable">{{ t('reports.web.share') }}</button>
    </tohfa-rp-header>
    <p class="ck-note ck-note-unavailable">{{ unavailable }}</p>

    <div class="chips rp-chips">
      @for (period of periods; track period) {
        <button type="button" class="chip" disabled [title]="t('reports.web.farmers.periodUnavailable')">{{ period }}</button>
      }
    </div>
    <tohfa-rp-chips name="cluster" [label]="t('reports.web.farmers.cluster')" [options]="clusters" [value]="cluster()" (valueChange)="setCluster($event)"></tohfa-rp-chips>

    @if (summary.error(); as err) {
      <tohfa-pr-gate [ready]="false" [error]="err" (retry)="summary.reload()"></tohfa-pr-gate>
    }
    <tohfa-rp-kpis [kpis]="kpis()"></tohfa-rp-kpis>

    <div class="rp-breakdowns">
      @for (title of stubs(); track title) {
        <section class="card">
          <h2 class="section-title pc-flush">{{ title }}</h2>
          <p class="caption rp-chart-empty">{{ t('wiringReports.common.noData') }}</p>
        </section>
      }
      <section class="card">
        <h2 class="section-title">{{ t('reports.web.farmers.payoutHealth') }}</h2>
        <tohfa-fin-rows [rows]="payoutRows"></tohfa-fin-rows>
      </section>
    </div>

    <section class="card rp-section">
      <h2 class="section-title pc-flush">{{ t('reports.web.farmers.top', { cluster: clusterName() }) }}</h2>
      <p class="caption">{{ t('reports.web.farmers.filtered', { cluster: clusterName() }) }}</p>
      @if (farmers.data() === undefined) {
        <tohfa-pr-gate [ready]="false" [error]="farmers.error()" (retry)="farmers.reload()"></tohfa-pr-gate>
      } @else if (rows().length === 0) {
        <tohfa-pr-empty [title]="t('reports.web.farmers.empty')" [body]="t('reports.web.farmers.emptySub', { cluster: clusterName() })"></tohfa-pr-empty>
      } @else {
        <div class="fin-table-wrap">
          <table class="fin-table">
            <thead>
              <tr>
                <th scope="col">{{ t('reports.web.farmers.col.farmer') }}</th>
                <th scope="col">{{ t('reports.web.farmers.col.zone') }}</th>
                <th scope="col">{{ t('reports.web.farmers.col.produce') }}</th>
                <th scope="col">{{ t('reports.web.farmers.col.rating') }}</th>
                <th scope="col">{{ t('reports.web.farmers.col.status') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (f of rows(); track f.id) {
                <tr>
                  <th scope="row">
                    <button type="button" class="link-btn" data-testid="reports.farmer" (click)="selected.set(f)">{{ f.name }}</button>
                    <br /><span class="caption">{{ f.code }}</span>
                  </th>
                  <td>{{ f.zone }}</td>
                  <td>{{ dash }}</td>
                  <td>{{ f.rating }}</td>
                  <td><tohfa-fin-badge [label]="f.status" [tone]="f.tone"></tohfa-fin-badge></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    @if (selected(); as f) {
      <tohfa-produce-modal [title]="f.name" [subtitle]="t('reports.web.farmers.detailSub', { code: f.code, zone: f.zone })" (closed)="selected.set(null)">
        <tohfa-fin-rows [rows]="details(f)"></tohfa-fin-rows>
      </tohfa-produce-modal>
    }
  `,
})
export class ReportsFarmersComponent {
  private readonly api = inject(ZonesService);
  readonly t = rt;
  readonly dash = NO_VALUE;
  readonly unavailable = rt('wiringReports.reports.exportUnavailable');
  readonly periods = [rt('reports.web.farmers.period.month'), rt('reports.web.farmers.period.quarter'), rt('reports.web.farmers.period.year')];
  readonly clusters = FARMER_CLUSTERS.map((cluster) => ({ value: cluster, label: clusterLabel(cluster) }));

  readonly cluster = signal<(typeof FARMER_CLUSTERS)[number]>('all');
  readonly clusterName = computed(() => clusterLabel(this.cluster()));
  readonly selected = signal<FarmerRow | null>(null);
  readonly summary = new Resource<FarmerCounts>();
  readonly farmers = new Resource<readonly FarmerDto[]>();
  readonly kpis = computed(() => farmersKpis(this.summary.data()));
  readonly rows = computed(() => farmerRows(this.farmers.data() ?? [], this.cluster()));
  readonly stubs = computed(() => [
    rt('reports.web.farmers.applicationTrend'),
    rt('reports.web.farmers.ratingTrend', { cluster: this.clusterName() }),
    rt('reports.web.farmers.harvest', { cluster: this.clusterName() }),
  ]);
  readonly payoutRows = [
    { id: 'disbursed', label: rt('reports.web.farmers.disbursed'), value: NO_VALUE },
    { id: 'escrow', label: rt('reports.web.farmers.escrow'), value: NO_VALUE },
    { id: 'hold', label: rt('reports.web.farmers.hold'), value: NO_VALUE },
  ];

  constructor() {
    this.summary.load('summary', () => this.api.farmerSummary());
    this.farmers.load('farmers', () => this.api.farmerPages(null).pipe(reduce<{ items: readonly FarmerDto[] }, FarmerDto[]>((all, page) => [...all, ...page.items], [])));
  }

  setCluster(value: string): void {
    this.cluster.set(FARMER_CLUSTERS.find((cluster) => cluster === value) ?? 'all');
  }

  details(f: FarmerRow): { id: string; label: string; value: string }[] {
    return [
      { id: 'rating', label: rt('reports.web.farmers.col.rating'), value: f.rating },
      { id: 'crop', label: rt('reports.web.farmers.primaryCrop'), value: NO_VALUE },
      { id: 'harvest', label: rt('reports.web.farmers.selectedHarvest'), value: NO_VALUE },
      { id: 'payout', label: rt('reports.web.farmers.settledPayout'), value: NO_VALUE },
      { id: 'status', label: rt('reports.web.farmers.col.status'), value: f.status },
    ];
  }
}
