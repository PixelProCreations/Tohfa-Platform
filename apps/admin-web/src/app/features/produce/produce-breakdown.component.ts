/**
 * Zone & Crop Breakdown (mobile ZoneCropBreakdownScreen): the open crop records. The tiles count the loaded records
 * only; the category chips do not narrow the list (neither the endpoint nor a record carries a category); the stage bar
 * is empty because no stage is sent.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { ProduceFiltersComponent } from './produce-filters.component';
import { ProduceHeaderComponent, ProduceStatsComponent, type ProduceStat } from './produce-parts.component';
import { GROWTH_STAGE_KEYS, OPEN_STATUSES, breakdownCard, breakdownKpis, firstZonePanel } from './produce-records.logic';
import { PRODUCE_DASH, countText, produceErrorText, todayInIndia } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { Resource } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';
import type { ProduceRecordListPage } from './produce.types';

@Component({
  selector: 'tohfa-produce-breakdown',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceStatsComponent, ProduceFiltersComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-header [title]="t('pc.breakdown.title')" icon="grid_view">
      <button type="button" class="btn" (click)="filtersOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ t('produce.filters.title') }}
      </button>
    </tohfa-produce-header>

    <tohfa-produce-stats [stats]="stats()"></tohfa-produce-stats>
    <p class="hint pc-lead">{{ t('wiringFarmers.produce.breakdown.footnote', { count: dash }) }}</p>

    <section class="ck-filter-shell">
      <div>
        <h2 class="section-title pc-flush">{{ t('pc.breakdown.category') }}</h2>
        <div class="chips pc-save-note">
          @for (c of store.categories.data()?.items ?? []; track c.id; let first = $first) {
            <button type="button" class="chip" [class.selected]="category() === null ? first : category() === c.id"
              [attr.aria-pressed]="category() === null ? first : category() === c.id" (click)="category.set(c.id)">{{ c.name }}</button>
          }
        </div>
      </div>
      <div class="chips">
        @for (s of subs; track s) {
          <button type="button" class="chip" [class.selected]="sub() === s" [attr.aria-pressed]="sub() === s" (click)="sub.set(s)">{{ t(s) }}</button>
        }
      </div>
    </section>

    <div class="ck-detail-grid">
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">psychiatry</span>
            <span>{{ t('pc.breakdown.records') }}</span>
          </h2>
          @if (records.data()) {
            <span class="pc-count-pill">{{ cards().length }}</span>
          }
        </div>
        <div class="ck-panel-body">
          @if (records.data()) {
            @if (cards().length === 0) {
              <tohfa-customer-state kind="empty" [title]="t('wiringFarmers.produce.breakdown.empty')"></tohfa-customer-state>
            } @else {
              <div class="pc-cards">
                @for (card of cards(); track card.id) {
                  <button type="button" class="pc-card-button" (click)="open(card.id)">
                    <span class="pc-card-button-main">
                      <span class="pc-card-title">{{ card.title }}</span>
                      <span class="pc-line">{{ card.sub }}</span>
                      <span class="bk-stages" aria-hidden="true">
                        @for (s of stages; track s) {
                          <span></span>
                        }
                      </span>
                      <span class="pc-line">{{ card.harvest }}</span>
                    </span>
                    <span class="pc-card-button-side">
                      <span class="badge badge-info">{{ card.status }}</span>
                      <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
                    </span>
                  </button>
                }
              </div>
            }
          } @else if (records.error()) {
            <tohfa-customer-state kind="error" [message]="error()" (retry)="records.reload()"></tohfa-customer-state>
          } @else {
            <tohfa-customer-state kind="loading"></tohfa-customer-state>
          }
        </div>
      </section>
      <section class="ck-panel">
        <div class="ck-panel-head">
          <h2>
            <span class="material-symbols-outlined" aria-hidden="true">location_on</span>
            <span>{{ t('wiringFarmers.produce.breakdown.zonePanel', { zone: panel().zone }) }}</span>
          </h2>
        </div>
        <div class="ck-panel-body">
          @for (farm of panel().farms; track farm.id) {
            <div class="kv"><span>{{ farm.name }}</span><span class="kv-value">{{ dash }}</span></div>
          } @empty {
            <div class="kv"><span>{{ dash }}</span><span class="kv-value">{{ dash }}</span></div>
          }
        </div>
      </section>
    </div>

    @if (filtersOpen()) {
      <tohfa-produce-filters (closed)="filtersOpen.set(false)"></tohfa-produce-filters>
    }
  `,
  styles: [
    '.bk-stages { display: grid; grid-template-columns: repeat(7, 1fr); gap: var(--space-4); }',
    '.bk-stages > span { height: 6px; border-radius: var(--r-pill); background: var(--tohfa-divider); }',
  ],
})
export class ProduceBreakdownComponent {
  private readonly api = inject(ProduceService);
  private readonly nav = inject(ProduceNav);
  readonly store = inject(ProduceStore);

  readonly t = pt;
  readonly dash = PRODUCE_DASH;
  readonly stages = GROWTH_STAGE_KEYS;
  readonly subs: readonly ProduceStringKey[] = ['pc.breakdown.sub.vegetables', 'pc.breakdown.sub.fruits', 'pc.breakdown.sub.spices'];
  readonly category = signal<string | null>(null);
  readonly sub = signal<ProduceStringKey>('pc.breakdown.sub.vegetables');
  readonly filtersOpen = signal(false);

  readonly records = new Resource<ProduceRecordListPage>();
  private readonly items = computed(() => this.records.data()?.items ?? []);
  readonly cards = computed(() => this.items().map(breakdownCard));
  readonly panel = computed(() => firstZonePanel(this.items()));
  readonly error = computed(() => produceErrorText(this.records.error()));
  readonly stats = computed<ProduceStat[]>(() => {
    const k = breakdownKpis(this.items(), todayInIndia());
    return [
      { label: pt('pc.breakdown.farms'), value: countText(k?.farms), icon: 'agriculture', tone: 'amber' },
      { label: pt('pc.breakdown.zones'), value: countText(k?.zones), icon: 'location_on', tone: 'info' },
      { label: pt('pc.breakdown.growing'), value: countText(k?.growingCrops), icon: 'eco', tone: 'ok' },
      { label: pt('pc.breakdown.harvest30'), value: countText(k?.harvestIn30), sub: pt('wiringFarmers.produce.breakdown.excluded', { count: PRODUCE_DASH }), icon: 'event', tone: 'purple' },
    ];
  });

  constructor() {
    this.store.loadCategories();
    effect(
      () => {
        const filters = { ...this.store.recordFilters(), statuses: OPEN_STATUSES };
        this.records.load(JSON.stringify(filters), () => this.api.records(filters));
      },
      { allowSignalWrites: true },
    );
  }

  open(id: string): void {
    this.store.record.set(this.items().find((r) => r.id === id) ?? null);
    this.nav.go({ view: 'record', id, from: 'breakdown' });
  }
}
