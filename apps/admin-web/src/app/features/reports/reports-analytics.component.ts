/** Analytics (mobile AnalyticsDashboardScreen): one dashboard at a time, for a period. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { Resource, inputValue } from '../produce/produce.resource';
import { ZonesService } from '../zones/zones.service';
import {
  barHeights,
  customerAnalytics,
  farmerAnalytics,
  salesAnalytics,
  warehouseAnalytics,
  type AnalyticsBody,
} from './reports-analytics.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { ANALYTICS_PERIODS, analyticsPeriodLabel, analyticsRange, type AnalyticsPeriod } from './reports-periods.logic';
import { visibleAnalytics, type AnalyticsCategory } from './reports-views.logic';
import { ReportsService } from './reports.service';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

@Component({
  selector: 'tohfa-rp-analytics',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="t('reports.web.home.analytics')" [subtitle]="t('reports.web.analytics.subtitle')"></tohfa-rp-header>
    <div class="pc-toolbar">
      <label class="field">
        <span class="label">{{ t('reports.web.analytics.selected') }}</span>
        <select class="select pc-filter-select" data-testid="reports.analytics.category" (change)="setCategory($event)">
          @for (c of categories; track c) {
            <option [value]="c" [selected]="c === category()">{{ titleOf(c) }}</option>
          }
        </select>
      </label>
      <tohfa-rp-chips name="period" [label]="t('reports.web.period')" [options]="periods" [value]="period()" (valueChange)="setPeriod($event)"></tohfa-rp-chips>
    </div>
    <p class="caption fin-note">{{ note() }}</p>

    @if (body.data(); as b) {
      <tohfa-rp-kpis [kpis]="b.kpis"></tohfa-rp-kpis>
      <div class="rp-breakdowns">
        @for (chart of charts(); track chart.id) {
          <section class="card" [attr.data-testid]="'reports.chart.' + chart.id">
            <div class="row-between">
              <div>
                <h2 class="section-title pc-flush">{{ chart.title }}</h2>
                @if (chart.subtitle) {
                  <p class="caption pc-flush">{{ chart.subtitle }}</p>
                }
              </div>
              <span class="fin-hero">{{ chart.metric }}</span>
            </div>
            @if (chart.bars.length === 0) {
              <p class="caption rp-chart-empty" role="status">{{ t('wiringReports.common.noData') }}</p>
            } @else {
              <ul class="rp-chart">
                @for (bar of chart.bars; track bar.label) {
                  <li class="rp-bar">
                    <span class="rp-bar-value">{{ bar.text }}</span>
                    <svg class="rp-bar-track" viewBox="0 0 10 100" preserveAspectRatio="none" aria-hidden="true">
                      <rect class="rp-bar-fill" x="0" width="10" [attr.y]="100 - bar.height" [attr.height]="bar.height"></rect>
                    </svg>
                    <span class="caption">{{ bar.label }}</span>
                  </li>
                }
              </ul>
            }
          </section>
        }
        @for (box of b.boxes; track box.id) {
          <section class="card">
            <h2 class="section-title pc-flush">{{ box.title }}</h2>
            <p class="caption">{{ box.subtitle }}</p>
            <tohfa-fin-rows [rows]="box.rows"></tohfa-fin-rows>
          </section>
        }
      </div>
    } @else {
      <tohfa-pr-gate [ready]="false" [error]="body.error()" (retry)="body.reload()"></tohfa-pr-gate>
    }
  `,
})
export class ReportsAnalyticsComponent {
  private readonly api = inject(ReportsService);
  private readonly farmers = inject(ZonesService);
  readonly t = rt;

  readonly categories = visibleAnalytics(inject(ReportsStore).can);
  readonly periods = ANALYTICS_PERIODS.map((period) => ({ value: period, label: analyticsPeriodLabel(period) }));
  readonly category = signal<AnalyticsCategory>(this.categories[0] ?? 'farmers');
  readonly period = signal<AnalyticsPeriod>('lastMonth');
  readonly body = new Resource<AnalyticsBody>();
  readonly charts = computed(() =>
    (this.body.data()?.charts ?? []).map((chart) => {
      const heights = barHeights(chart.bars);
      return { ...chart, bars: chart.bars.map((bar, i) => ({ ...bar, height: heights[i] ?? 0 })) };
    }),
  );
  /** The farmer counts and the stock are current figures, whatever the period. */
  readonly note = computed(() => {
    const text = rt(`reports.web.analytics.${this.category()}.subtitle`);
    return this.isSnapshot() ? `${text} · ${rt('reports.web.analytics.snapshot')}` : text;
  });

  constructor() {
    effect(
      () => {
        const category = this.category();
        const period = this.period();
        untracked(() => {
          this.body.load(this.isSnapshot() ? category : `${category}:${period}`, () => this.request(category, period));
        });
      },
      { allowSignalWrites: true },
    );
  }

  titleOf(category: AnalyticsCategory): string {
    return rt(`reports.web.analytics.${category}.title`);
  }

  setCategory(event: Event): void {
    const value = inputValue(event);
    this.category.set(this.categories.find((category) => category === value) ?? this.category());
  }

  setPeriod(value: string): void {
    this.period.set(ANALYTICS_PERIODS.find((period) => period === value) ?? 'lastMonth');
  }

  private isSnapshot(): boolean {
    return this.category() === 'farmers' || this.category() === 'warehouses';
  }

  private request(category: AnalyticsCategory, period: AnalyticsPeriod): Observable<AnalyticsBody> {
    const range = analyticsRange(period);
    const filters = { range, warehouseId: '' };
    switch (category) {
      case 'farmers':
        return this.farmers.farmerSummary().pipe(map(farmerAnalytics));
      case 'customers':
        return this.api.report('customers', filters).pipe(map((dto) => customerAnalytics(dto, range)));
      case 'warehouses':
        return this.api.report('inventory', filters).pipe(map(warehouseAnalytics));
      case 'sales':
        return this.api.report('sales', filters).pipe(map((dto) => salesAnalytics(dto, range, analyticsPeriodLabel(period))));
    }
  }
}
