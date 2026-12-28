/**
 * Price History & Counter-Offers (mobile PriceHistoryScreen): pick a crop, then its ceiling changes. Counter-offers
 * have no admin history endpoint, so that section is the mobile empty state.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { filterCeilingRows, cropGradeTitle, GRADE_ALL, noValue, windowStatusLabel, windowStatusTone, type CeilingFilterState } from './pricing-ceiling.logic';
import { PricingFilterSheetComponent } from './pricing-filter-sheet.component';
import { historyChangeLine, historyCropChoices, historyDetailRows, historyTitle, type HistoryCropChoice } from './pricing-history.logic';
import { toCeilingHistory, toFairPriceRow, todayInIndia } from './pricing-mappers.logic';
import {
  PricingCategoryChipsComponent,
  PricingDetailsComponent,
  PricingEmptyComponent,
  PricingGateComponent,
  PricingHeaderComponent,
  PricingSearchComponent,
} from './pricing-parts.component';
import { PagedList } from './pricing.resource';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';
import type { CeilingHistoryRowView, FairPriceDto } from './pricing.types';

@Component({
  selector: 'tohfa-pr-history',
  standalone: true,
  imports: [
    PricingHeaderComponent,
    PricingEmptyComponent,
    PricingGateComponent,
    PricingSearchComponent,
    PricingDetailsComponent,
    PricingCategoryChipsComponent,
    PricingFilterSheetComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingCeiling.history.title')" [subtitle]="t('pricingCeiling.history.subtitle')">
      @if (cropId()) {
        <button type="button" class="btn" (click)="sheet.set(true)">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span>{{ t('pricingCeiling.filter.title') }}</span>
        </button>
      }
    </tohfa-pr-header>

    @if (cropId()) {
      <div class="ck-filter-shell">
        <tohfa-pr-search [placeholder]="t('pricingCeiling.history.searchPlaceholder')" [(value)]="search"></tohfa-pr-search>
      </div>
    }

    <h2 class="section-title">{{ t('pricingCeiling.history.counterOffers.title') }}</h2>
    <tohfa-pr-empty [title]="t('pricingCeiling.history.counterOffers.empty')"></tohfa-pr-empty>

    @if (cropId()) {
      <h2 class="section-title">{{ t('pricingCeiling.history.records.title', { count: shown().length }) }}</h2>
      <tohfa-pr-gate [ready]="history.loaded()" [error]="history.error()" (retry)="history.reload()"></tohfa-pr-gate>
      @if (history.loaded()) {
        @if (shown().length === 0 && !history.error()) {
          <tohfa-pr-empty [title]="t(history.items().length === 0 ? 'pricingCeiling.history.empty' : 'pricingCeiling.history.emptySearch')"></tohfa-pr-empty>
        }
        <div class="stack">
          @for (row of shown(); track row.id) {
            <button type="button" class="pc-card-button" (click)="details.set(row)">
              <span class="pc-card-button-main">
                <span class="name">{{ title(row) }}</span>
                <span class="meta">{{ changeLine(row) }}</span>
                <span class="meta">{{ t('pricingCeiling.history.changedByLine', { name: dash }) }}</span>
                @if (row.notes) {
                  <span class="meta">{{ t('pricing.web.missingLine', { label: t('pricingCeiling.details.notes'), value: row.notes }) }}</span>
                }
              </span>
              <span class="badge" [class.badge-ok]="tone(row) === 'success'" [class.badge-info]="tone(row) === 'info'" [class.badge-muted]="tone(row) === 'muted'">{{ status(row) }}</span>
            </button>
          }
        </div>
        @if (history.hasMore()) {
          <div class="btn-row">
            <button type="button" class="btn" [disabled]="history.loading()" (click)="history.loadMore()">{{ t('pricingCeiling.loadMore') }}</button>
          </div>
        }
      }
    } @else {
      <h2 class="section-title">{{ t('pricingCeiling.history.pickCrop.title') }}</h2>
      <tohfa-pr-gate [ready]="priced.complete()" [error]="priced.error()" (retry)="priced.reload()"></tohfa-pr-gate>
      @if (priced.complete()) {
        <tohfa-pr-category-chips [categories]="store.categories()" [(value)]="category"></tohfa-pr-category-chips>
        @if (choices().length === 0) {
          <tohfa-pr-empty [title]="t('pricingCeiling.history.pickCrop.title')" [body]="t('pricingCeiling.history.pickCrop.subtitle')"></tohfa-pr-empty>
        }
        <div class="pr-quick">
          @for (c of choices(); track c.cropId + c.grade) {
            <button type="button" class="pc-card-button" [attr.data-testid]="'pricing.history.' + c.cropId" (click)="pick(c)">
              <span class="pc-card-button-main">
                <span class="name">{{ choiceTitle(c) }}</span>
                @if (c.categoryName) {
                  <span class="meta">{{ c.categoryName }}</span>
                }
              </span>
              <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
            </button>
          }
        </div>
      }
    }

    @if (details(); as row) {
      <tohfa-pr-details
        [title]="t('pricingCeiling.history.details.title')"
        [rows]="detailRows(row)"
        [note]="t('pricingCeiling.history.details.lockNotice')"
        (closed)="details.set(null)"
      ></tohfa-pr-details>
    }
    @if (sheet()) {
      <tohfa-pr-filter-sheet
        [applied]="filters()"
        [showCategory]="false"
        [unavailable]="t('pricingCeiling.filter.status')"
        (appliedChange)="apply($event)"
        (cleared)="apply(initial())"
        (closed)="sheet.set(false)"
      ></tohfa-pr-filter-sheet>
    }
  `,
})
export class PricingHistoryComponent {
  private readonly api = inject(PricingService);
  private readonly nav = inject(PricingNav);
  readonly store = inject(PricingStore);
  private readonly today = todayInIndia();

  readonly cropId = computed(() => this.nav.target().cropId ?? '');
  /** The list opens on the grade it was asked for; Reset returns to it. */
  readonly initial = computed<CeilingFilterState>(() => ({ grade: this.nav.target().grade ?? GRADE_ALL, inForceOn: '' }));

  readonly search = signal('');
  readonly category = signal('');
  readonly filters = signal<CeilingFilterState>({ grade: GRADE_ALL, inForceOn: '' });
  readonly sheet = signal(false);
  readonly details = signal<CeilingHistoryRowView | null>(null);

  /** Every page: the picker lists the priced crops from these rows. */
  readonly priced = new PagedList<FairPriceDto>(true);
  readonly choices = computed(() =>
    historyCropChoices(
      this.priced.items().map((dto) => toFairPriceRow(dto, this.today)),
      this.store.crops(),
      this.store.categoryNames(),
    ).filter((c) => this.category() === '' || c.categoryId === this.category()),
  );

  readonly history = new PagedList<FairPriceDto>();
  readonly shown = computed(() => filterCeilingRows(toCeilingHistory(this.history.items(), this.today), this.search()));

  readonly t = prt;
  readonly dash = noValue();
  readonly title = historyTitle;
  readonly changeLine = historyChangeLine;
  readonly detailRows = historyDetailRows;

  constructor() {
    effect(
      () => {
        const cropId = this.cropId();
        const initial = this.initial();
        untracked(() => {
          this.search.set('');
          this.filters.set(initial);
          if (cropId !== '') this.loadHistory();
          else this.loadPicker();
        });
      },
      { allowSignalWrites: true },
    );
  }

  choiceTitle(choice: HistoryCropChoice): string {
    return cropGradeTitle(choice.cropName, choice.grade);
  }

  status(row: CeilingHistoryRowView): string {
    return windowStatusLabel(row.windowStatus);
  }

  tone(row: CeilingHistoryRowView): string {
    return windowStatusTone(row.windowStatus);
  }

  pick(choice: HistoryCropChoice): void {
    this.nav.go({ view: 'history', cropId: choice.cropId, grade: choice.grade });
  }

  apply(next: CeilingFilterState): void {
    this.filters.set(next);
    this.sheet.set(false);
    this.loadHistory();
  }

  private loadHistory(): void {
    const cropId = this.cropId();
    const { grade } = this.filters();
    this.history.load((cursor) => this.api.fairPriceHistory({ cropId, grade: grade === GRADE_ALL ? undefined : grade, cursor }));
  }

  private loadPicker(): void {
    this.store.loadCategories();
    this.store.loadCrops();
    this.priced.load((cursor) => this.api.fairPrices({ cursor }));
  }
}
