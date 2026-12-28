/**
 * Crop History & Records (mobile CropHistoryRecordsScreen): GET /admin/produce/records?status=HARVESTED. The counter is
 * the server's total. The compare popup is a mobile stub: it lists the four rows with dashes, whatever is selected.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { CustomerStateComponent } from '../customers/customers-parts.component';
import { ProduceFiltersComponent } from './produce-filters.component';
import { ProduceModalComponent } from './produce-modal.component';
import { ProduceHeaderComponent } from './produce-parts.component';
import { HARVESTED_ONLY, historyCard, toggleId } from './produce-records.logic';
import { PRODUCE_DASH, produceErrorText } from './produce.logic';
import { ProduceNav } from './produce.nav';
import { Resource, debouncedSearch, inputValue } from './produce.resource';
import { ProduceService } from './produce.service';
import { ProduceStore } from './produce.store';
import { pt, type ProduceStringKey } from './produce.strings';
import type { ProduceRecordListPage } from './produce.types';

@Component({
  selector: 'tohfa-produce-history',
  standalone: true,
  imports: [ProduceHeaderComponent, ProduceFiltersComponent, ProduceModalComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', './produce-shared.css'],
  template: `
    <tohfa-produce-header [title]="t('wiringFarmers.produce.history.header')" [subtitle]="count()" icon="history">
      <button type="button" class="btn" (click)="compareOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">compare_arrows</span>{{ t('wiringFarmers.produce.history.compare', { count: compare().length }) }}
      </button>
    </tohfa-produce-header>

    <div class="ck-toolbar-card">
      <label class="ck-search-box">
        <span class="material-symbols-outlined" aria-hidden="true">search</span>
        <input class="input" type="search" [placeholder]="t('wiringFarmers.produce.history.search')" [attr.aria-label]="t('wiringFarmers.produce.history.search')"
          [value]="search()" (input)="search.set(val($event))" />
      </label>
      <button type="button" class="btn" (click)="filtersOpen.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>{{ t('produce.filters.title') }}
      </button>
    </div>

    <section class="ck-panel">
      <div class="ck-panel-head">
        <h2>
          <span class="material-symbols-outlined" aria-hidden="true">history</span>
          <span>{{ t('wiringFarmers.produce.history.header') }}</span>
        </h2>
        @if (records.data()) {
          <span class="pc-count-pill">{{ cards().length }}</span>
        }
      </div>
      <div class="ck-panel-body">
        @if (records.data()) {
          @if (cards().length === 0) {
            <tohfa-customer-state kind="empty" [title]="t('wiringFarmers.produce.history.empty')"></tohfa-customer-state>
          } @else {
            <div class="pc-cards">
              @for (card of cards(); track card.id) {
                <article class="card">
                  <div class="pc-card-head">
                    <h3 class="pc-card-title">{{ card.title }}</h3>
                    <span class="badge badge-ok">{{ card.badge }}</span>
                  </div>
                  @for (line of card.lines; track $index) {
                    <p class="pc-line">{{ line }}</p>
                  }
                  <div class="pc-card-actions">
                    <button type="button" class="btn btn-sm" (click)="open(card.id)">{{ t('wiringFarmers.produce.history.open') }}</button>
                    <button type="button" class="btn btn-sm" [class.active]="compare().includes(card.id)" [attr.aria-pressed]="compare().includes(card.id)" (click)="toggle(card.id)">
                      {{ t(compare().includes(card.id) ? 'wiringFarmers.produce.history.selected' : 'wiringFarmers.produce.history.select') }}
                    </button>
                  </div>
                </article>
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

    @if (filtersOpen()) {
      <tohfa-produce-filters (closed)="filtersOpen.set(false)"></tohfa-produce-filters>
    }
    @if (compareOpen()) {
      <tohfa-produce-modal [title]="t('pc.compare.title')" (closed)="compareOpen.set(false)">
        <table class="hs-compare">
          <thead><tr><td></td><th scope="col">{{ t('pc.compare.a') }}</th><th scope="col">{{ t('pc.compare.b') }}</th></tr></thead>
          <tbody>
            @for (row of compareRows; track row) {
              <tr><th scope="row">{{ t(row) }}</th><td>{{ dash }}</td><td>{{ dash }}</td></tr>
            }
          </tbody>
        </table>
        <div class="btn-row"><button type="button" class="btn btn-primary" (click)="compareOpen.set(false)">{{ t('produce.close') }}</button></div>
      </tohfa-produce-modal>
    }
  `,
  styles: [
    '.hs-compare { width: 100%; border-collapse: collapse; font-size: var(--fs-cell); }',
    '.hs-compare th, .hs-compare td { text-align: left; padding: var(--space-10); border-bottom: 1px solid var(--tohfa-divider); }',
    '.hs-compare tbody th { font-weight: var(--fw-regular); color: var(--tohfa-slate); }',
  ],
})
export class ProduceHistoryComponent {
  private readonly api = inject(ProduceService);
  private readonly store = inject(ProduceStore);
  private readonly nav = inject(ProduceNav);

  readonly t = pt;
  readonly val = inputValue;
  readonly dash = PRODUCE_DASH;
  readonly compareRows: readonly ProduceStringKey[] = ['pc.table.crop', 'pc.compare.season', 'pc.compare.zonePlot', 'pc.compare.quantity'];
  readonly search = signal('');
  private readonly q = debouncedSearch(this.search);
  readonly compare = signal<readonly string[]>([]);
  readonly compareOpen = signal(false);
  readonly filtersOpen = signal(false);

  readonly records = new Resource<ProduceRecordListPage>();
  readonly cards = computed(() => (this.records.data()?.items ?? []).map(historyCard));
  readonly error = computed(() => produceErrorText(this.records.error()));
  readonly count = computed(() => {
    const total = this.records.data()?.page.total;
    return total === undefined ? PRODUCE_DASH : pt('wiringFarmers.produce.history.count', { count: total });
  });

  constructor() {
    effect(
      () => {
        const filters = { ...this.store.recordFilters(), q: this.q(), statuses: HARVESTED_ONLY };
        this.records.load(JSON.stringify(filters), () => this.api.records(filters));
      },
      { allowSignalWrites: true },
    );
  }

  toggle(id: string): void {
    this.compare.update((ids) => toggleId(ids, id));
  }

  open(id: string): void {
    this.store.record.set(this.records.data()?.items.find((r) => r.id === id) ?? null);
    this.nav.go({ view: 'record', id, from: 'history' });
  }
}
