/** Fair Prices: the ceilings in force, one card per crop (mobile SuperAdminCeilingView). */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { inputValue } from '../produce/produce.resource';
import {
  ceilingDetailRows,
  ceilingKpis,
  cropGradeTitle,
  dayText,
  filterCeilingRows,
  frequencyLabel,
  GRADE_ALL,
  GRADE_FILTER_OPTIONS,
  gradeFilterLabel,
  gradeLabel,
  groupCeilingRowsByCrop,
  INITIAL_CEILING_FILTERS,
  noValue,
  priceText,
  toFairListFilters,
  type CeilingFilterState,
  type GroupedCropCeiling,
} from './pricing-ceiling.logic';
import { PricingCropCardComponent, type CropCardView } from './pricing-crop-card.component';
import { PricingFilterSheetComponent } from './pricing-filter-sheet.component';
import { toFairPriceRow, todayInIndia } from './pricing-mappers.logic';
import { PricingDetailsComponent, PricingEmptyComponent, PricingGateComponent, PricingHeaderComponent, PricingSearchComponent } from './pricing-parts.component';
import { PagedList } from './pricing.resource';
import { PERM } from './pricing-views.logic';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';
import { FAIR_PRICE_FREQUENCIES, type FairPriceDto, type FairPriceRowView } from './pricing.types';

const ALL = 'ALL';

function cardOf(group: GroupedCropCeiling): CropCardView {
  const cell = (key: string, label: string, row: FairPriceRowView | null) => ({ key, label, price: priceText(row?.ceilingPrice ?? null) });
  const { primaryRow } = group;
  return {
    id: group.cropId,
    cropName: group.cropName,
    categoryName: primaryRow.category?.name ?? null,
    imageUrl: primaryRow.imageUrl ?? null,
    dateLine: cropGradeTitle(dayText(primaryRow.effectiveFrom), primaryRow.grade),
    cells: [
      cell('GRADE_1', gradeLabel('GRADE_1'), group.grade1),
      cell('GRADE_2', gradeLabel('GRADE_2'), group.grade2),
      cell('GRADE_3', gradeLabel('GRADE_3'), group.grade3),
    ],
    badge: { label: frequencyLabel(group.frequency), tone: group.frequency === 'DAILY' ? 'type' : 'ok' },
    actions: [
      { key: 'history', label: prt('pricingCeiling.sa.historyLink') },
      { key: 'details', label: prt('pricingCeiling.sa.detailsLink') },
    ],
  };
}

@Component({
  selector: 'tohfa-pr-ceilings',
  standalone: true,
  imports: [
    PricingHeaderComponent,
    PricingEmptyComponent,
    PricingGateComponent,
    PricingSearchComponent,
    PricingDetailsComponent,
    PricingCropCardComponent,
    PricingFilterSheetComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingCeiling.ceiling.titleManagement')" [subtitle]="t('pricingCeiling.ceiling.subtitle')">
      @if (canBulk) {
        <button type="button" class="btn" (click)="nav.go({ view: 'bulk-update', from: 'fair-prices' })">{{ t('pricingCeiling.sa.bulkUpdate') }}</button>
      }
      @if (canSet) {
        <button type="button" class="btn btn-primary" (click)="nav.go({ view: 'set-ceiling', from: 'fair-prices' })">{{ t('pricingCeiling.sa.setFairPriceCeiling') }}</button>
      }
    </tohfa-pr-header>

    <dl class="pc-stats">
      @for (k of kpis(); track k.label) {
        <div class="pc-stat">
          <div class="pc-stat-body">
            <dt class="pc-stat-label">{{ k.label }}</dt>
            <dd class="pc-stat-value">{{ k.value }}</dd>
          </div>
        </div>
      }
    </dl>

    <div class="ck-filter-shell">
      <div class="pc-toolbar pc-flush">
        <tohfa-pr-search class="spacer" [placeholder]="t('pricingCeiling.sa.searchPlaceholder')" [(value)]="search"></tohfa-pr-search>
        <select class="select pc-filter-select" [attr.aria-label]="t('pricingCeiling.sa.allCrops')" (change)="crop.set(read($event))">
          <option [value]="all" [selected]="crop() === all">{{ t('pricingCeiling.sa.allCrops') }}</option>
          @for (c of cropChoices(); track c.id) {
            <option [value]="c.id" [selected]="crop() === c.id">{{ c.name }}</option>
          }
        </select>
        <select class="select pc-filter-select" [attr.aria-label]="t('pricingCeiling.sa.allGrades')" (change)="setGrade(read($event))">
          @for (g of grades; track g) {
            <option [value]="g" [selected]="filters().grade === g">{{ g === gradeAll ? t('pricingCeiling.sa.allGrades') : gradeLabel(g) }}</option>
          }
        </select>
        <select class="select pc-filter-select" [attr.aria-label]="t('pricingCeiling.sa.allFrequency')" (change)="frequency.set(read($event))">
          <option [value]="all" [selected]="frequency() === all">{{ t('pricingCeiling.sa.allFrequency') }}</option>
          @for (f of frequencies; track f) {
            <option [value]="f" [selected]="frequency() === f">{{ frequencyLabel(f) }}</option>
          }
        </select>
        <button type="button" class="btn" (click)="sheet.set(true)">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span>{{ t('pricingCeiling.filter.title') }}</span>
        </button>
      </div>
    </div>

    <p class="count-line">{{ t('pricingCeiling.sa.cropsCount', { count: groups().length }) }}</p>
    <tohfa-pr-gate [ready]="list.loaded()" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    @if (list.loaded()) {
      @if (groups().length === 0 && !list.error()) {
        <tohfa-pr-empty [title]="emptyText()"></tohfa-pr-empty>
      }
      <div class="pc-cards">
        @for (group of groups(); track group.cropId) {
          <tohfa-pr-crop-card [card]="card(group)" (opened)="openCard(group)" (action)="act($event, group)"></tohfa-pr-crop-card>
        }
      </div>
      @if (list.hasMore()) {
        <div class="btn-row">
          <button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t('pricingCeiling.loadMore') }}</button>
        </div>
      }
    }

    @if (details(); as row) {
      <tohfa-pr-details
        [title]="title(row)"
        [rows]="detailRows(row)"
        [noteTitle]="t('pricingCeiling.details.recentChanges')"
        [note]="t('pricingCeiling.details.recentChangesUnavailable')"
        (closed)="details.set(null)"
      ></tohfa-pr-details>
    }
    @if (sheet()) {
      <tohfa-pr-filter-sheet
        [applied]="filters()"
        [showDate]="true"
        [unavailable]="t('pricingCeiling.filter.records')"
        (appliedChange)="applyFilters($event)"
        (cleared)="reset()"
        (closed)="sheet.set(false)"
      ></tohfa-pr-filter-sheet>
    }
  `,
})
export class PricingCeilingsComponent {
  private readonly api = inject(PricingService);
  private readonly store = inject(PricingStore);
  private readonly today = todayInIndia();
  readonly nav = inject(PricingNav);

  readonly canSet = this.store.can(PERM.fairSet) && this.store.can(PERM.fairBulk);
  readonly canBulk = this.store.can(PERM.fairBulk);

  readonly search = signal('');
  readonly crop = signal(ALL);
  readonly frequency = signal(ALL);
  readonly filters = signal<CeilingFilterState>(INITIAL_CEILING_FILTERS);
  readonly sheet = signal(false);
  readonly details = signal<FairPriceRowView | null>(null);

  readonly list = new PagedList<FairPriceDto>();
  private readonly rows = computed(() => this.list.items().map((dto) => toFairPriceRow(dto, this.today)));
  readonly groups = computed(() =>
    groupCeilingRowsByCrop(
      filterCeilingRows(this.rows(), this.search()).filter(
        (r) => (this.crop() === ALL || r.cropId === this.crop()) && (this.frequency() === ALL || r.frequency === this.frequency()),
      ),
    ),
  );
  readonly kpis = computed(() => {
    const k = ceilingKpis(this.list.loaded() && this.list.error() === null ? this.rows() : null);
    return [
      { label: prt('pricingCeiling.sa.totalCeilings'), value: k.total },
      { label: prt('pricingCeiling.sa.active'), value: k.active },
      { label: prt('pricingCeiling.sa.upcoming'), value: k.upcoming },
    ];
  });
  /** The priced crops, plus the active crops of the chosen category that have no ceiling yet. */
  readonly cropChoices = computed(() => {
    const names = new Map(this.rows().map((r) => [r.cropId, r.cropName ?? noValue()]));
    const category = this.filters().categoryId;
    for (const c of this.store.cropOptions()) if ((!category || c.categoryId === category) && !names.has(c.cropId)) names.set(c.cropId, c.cropName);
    return [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  });
  readonly emptyText = computed(() => {
    const filtering = this.crop() !== ALL || this.frequency() !== ALL || Object.keys(toFairListFilters(this.filters())).length > 0;
    if (filtering) return prt('pricingCeiling.ceiling.emptyFiltered');
    return prt(this.rows().length === 0 ? 'pricingCeiling.ceiling.empty' : 'pricingCeiling.ceiling.emptySearch');
  });

  readonly t = prt;
  readonly read = inputValue;
  readonly all = ALL;
  readonly gradeAll = GRADE_ALL;
  readonly grades = GRADE_FILTER_OPTIONS;
  readonly frequencies = FAIR_PRICE_FREQUENCIES;
  readonly gradeLabel = gradeFilterLabel;
  readonly frequencyLabel = frequencyLabel;
  readonly card = cardOf;
  readonly detailRows = ceilingDetailRows;

  constructor() {
    this.store.loadCrops();
    effect(
      () => {
        const query = toFairListFilters(this.filters());
        untracked(() => this.list.load((cursor) => this.api.fairPrices({ ...query, cursor })));
      },
      { allowSignalWrites: true },
    );
  }

  title(row: FairPriceRowView): string {
    return cropGradeTitle(row.cropName, row.grade);
  }

  setGrade(value: string): void {
    this.filters.update((f) => ({ ...f, grade: GRADE_FILTER_OPTIONS.find((g) => g === value) ?? GRADE_ALL }));
  }

  applyFilters(next: CeilingFilterState): void {
    this.filters.set(next);
    this.sheet.set(false);
  }

  reset(): void {
    this.filters.set(INITIAL_CEILING_FILTERS);
    this.crop.set(ALL);
    this.frequency.set(ALL);
    this.sheet.set(false);
  }

  /** Without the write codes the card opens its details instead. */
  openCard(group: GroupedCropCeiling): void {
    if (this.canSet) this.nav.go({ view: 'set-ceiling', cropId: group.cropId, from: 'fair-prices' });
    else this.details.set(group.primaryRow);
  }

  act(key: string, group: GroupedCropCeiling): void {
    if (key === 'history') this.nav.go({ view: 'history', cropId: group.cropId, grade: group.primaryRow.grade, from: 'fair-prices' });
    else this.details.set(group.primaryRow);
  }
}
