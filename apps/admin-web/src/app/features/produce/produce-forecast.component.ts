/**
 * Harvest Forecast & Insights (mobile HarvestForecastInsightsScreen). Computed from the loaded records; both tabs show
 * the same card, the confidence has no source (a dash), and the export popup downloads nothing: both of its buttons
 * only close it, exactly as on mobile.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { ProduceModalComponent } from './produce-modal.component';
import { ProduceHeaderComponent } from './produce-parts.component';
import { FORECAST_WINDOWS, forecastProjection } from './produce-records.logic';
import { PRODUCE_DASH, countText, produceErrorText, todayInIndia } from './produce.logic';
import { Resource } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt } from './produce.strings';
import type { ProduceRecordListPage } from './produce.types';

@Component({
  selector: 'tohfa-produce-forecast',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-header [title]="t('pc.forecast.title')" icon="trending_up">
      <button type="button" class="btn" (click)="exportOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">download</span>{{ t('pc.export.title') }}
      </button>
    </tohfa-produce-header>

    <div class="ck-toolbar-card">
      <div class="tabs pc-flush">
        @for (key of tabs; track key) {
          <button type="button" class="tab" [class.active]="tab() === key" [attr.aria-pressed]="tab() === key" (click)="tab.set(key)">{{ t(key) }}</button>
        }
      </div>
      <div class="chips">
        @for (w of windows; track w.label) {
          <button type="button" class="chip" [class.selected]="days() === w.days" [attr.aria-pressed]="days() === w.days" (click)="days.set(w.days)">{{ t(w.label) }}</button>
        }
      </div>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">trending_up</span>
          <span>{{ t('pc.forecast.card') }}</span>
        </h2>
      </div>
      <div class="ck-panel-body">
        @if (records.error() && !records.data()) {
          <p class="ck-note ck-note-error" role="alert">
            {{ error() }} <button type="button" class="link-btn" (click)="records.reload()">{{ t('async.retry') }}</button>
          </p>
        }
        <div class="kv"><span class="kv-label">{{ t('pc.forecast.volume') }}</span><span class="kv-value">{{ projection()?.expectedVolume ?? dash }}</span></div>
        <div class="kv"><span class="kv-label">{{ t('pc.forecast.cropTypes') }}</span><span class="kv-value">{{ cropTypes() }}</span></div>
        <div class="kv"><span class="kv-label">{{ t('pc.forecast.confidence') }}</span><span class="kv-value">{{ dash }}</span></div>
      </div>
    </section>

    @if (exportOpen()) {
      <tohfa-produce-modal [title]="t('pc.export.title')" (closed)="exportOpen.set(false)">
        <div class="kv"><span class="kv-label">{{ t('pc.export.rows') }}</span><span class="kv-value">{{ rowCount() }}</span></div>
        <div class="kv"><span class="kv-label">{{ t('pc.export.columns') }}</span><span class="kv-value">{{ t('pc.export.columnList') }}</span></div>
        <p class="hint">{{ t('pc.export.footnote') }}</p>
        <div class="btn-row">
          <button type="button" class="btn" (click)="exportOpen.set(false)">{{ t('produce.close') }}</button>
          <button type="button" class="btn btn-primary" (click)="exportOpen.set(false)">{{ t('pc.export.download') }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class ProduceForecastComponent {
  private readonly api = inject(ProduceService);
  private readonly store = inject(ProduceStore);

  readonly t = pt;
  readonly dash = PRODUCE_DASH;
  readonly tabs = ['pc.forecast.tab.forecast', 'pc.forecast.tab.insights'] as const;
  readonly tab = signal<(typeof this.tabs)[number]>('pc.forecast.tab.forecast');
  readonly windows = FORECAST_WINDOWS;
  readonly days = signal<number | null>(null);
  readonly exportOpen = signal(false);

  readonly records = new Resource<ProduceRecordListPage>();
  /** Every crop record, whatever the filters: what the export popup says it would contain. */
  private readonly total = new Resource<number | undefined>();
  readonly projection = computed(() => forecastProjection(this.records.data()?.items ?? [], this.days(), todayInIndia()));
  readonly cropTypes = computed(() => countText(this.projection()?.activeCropTypes));
  readonly error = computed(() => produceErrorText(this.records.error()));
  readonly rowCount = computed(() => {
    const total = this.total.data();
    return total === undefined ? PRODUCE_DASH : pt('pc.export.rowCount', { count: total });
  });

  constructor() {
    this.total.load('total', () => this.api.recordCount({}));
    effect(
      () => {
        const filters = this.store.recordFilters();
        this.records.load(JSON.stringify(filters), () => this.api.records(filters));
      },
      { allowSignalWrites: true },
    );
  }
}
