/** Retail Pricing: the retail prices in force, one card per crop (mobile RetailPricingScreen). */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { GRADE_ALL, INITIAL_CEILING_FILTERS, type CeilingFilterState } from './pricing-ceiling.logic';
import { PricingCropCardComponent, type CropCardView } from './pricing-crop-card.component';
import { PricingFilterSheetComponent } from './pricing-filter-sheet.component';
import { toRetailPriceRow } from './pricing-mappers.logic';
import { PricingEmptyComponent, PricingGateComponent, PricingHeaderComponent, PricingSearchComponent } from './pricing-parts.component';
import { filterRetailRows, groupRetailRowsByCrop, retailCropCardView, retailPricingAccess, toRetailListFilters, type RetailCropGroup } from './pricing-retail.logic';
import { PagedList } from './pricing.resource';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt } from './pricing.strings';
import type { RetailPriceDto } from './pricing.types';

@Component({
  selector: 'tohfa-pr-retail',
  standalone: true,
  imports: [PricingHeaderComponent, PricingEmptyComponent, PricingGateComponent, PricingSearchComponent, PricingCropCardComponent, PricingFilterSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingRetail.header.title')" [subtitle]="t('pricingRetail.header.subtitle')">
      @if (access.canEditRetail) {
        <button type="button" class="btn btn-primary" data-testid="pricing.retail.create" (click)="nav.go({ view: 'edit-retail' })">{{ t('pricingRetail.create.button') }}</button>
      }
    </tohfa-pr-header>

    <div class="ck-filter-shell">
      <div class="pc-toolbar pc-flush">
        <tohfa-pr-search class="spacer" [placeholder]="t('pricingRetail.search.placeholder')" [(value)]="search"></tohfa-pr-search>
        <button type="button" class="btn" (click)="sheet.set(true)">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          <span>{{ t('pricingRetail.filter.heading') }}</span>
        </button>
      </div>
    </div>

    <tohfa-pr-gate [ready]="list.loaded()" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    @if (list.loaded()) {
      @if (list.items().length > 0) {
        <p class="count-line">{{ t('pricingRetail.list.count', { count: shown().length }) }}</p>
      }
      @if (shown().length === 0 && !list.error()) {
        <tohfa-pr-empty [title]="t(filtering() ? 'pricingRetail.empty.filtered' : 'pricingRetail.empty.title')"></tohfa-pr-empty>
      }
      <div class="pc-cards">
        @for (group of groups(); track group.cropId) {
          <tohfa-pr-crop-card [card]="card(group)" (opened)="access.canEditRetail ? edit(group) : breakdown(group)" (action)="$event === 'edit' ? edit(group) : breakdown(group)"></tohfa-pr-crop-card>
        }
      </div>
      @if (list.hasMore()) {
        <div class="btn-row">
          <button type="button" class="btn" [disabled]="list.loading()" (click)="list.loadMore()">{{ t('pricingRetail.loadMore') }}</button>
        </div>
      }
    }

    @if (sheet()) {
      <tohfa-pr-filter-sheet
        [applied]="filters()"
        [unavailable]="t('pricingRetail.filter.status')"
        (appliedChange)="apply($event)"
        (cleared)="apply(initial)"
        (closed)="sheet.set(false)"
      ></tohfa-pr-filter-sheet>
    }
  `,
})
export class PricingRetailComponent {
  private readonly api = inject(PricingService);
  private readonly store = inject(PricingStore);
  readonly nav = inject(PricingNav);
  readonly access = retailPricingAccess(this.store.can);

  readonly search = signal('');
  readonly filters = signal<CeilingFilterState>(INITIAL_CEILING_FILTERS);
  readonly sheet = signal(false);
  readonly initial = INITIAL_CEILING_FILTERS;

  readonly list = new PagedList<RetailPriceDto>();
  readonly shown = computed(() => filterRetailRows(this.list.items().map(toRetailPriceRow), this.search()));
  readonly groups = computed(() => groupRetailRowsByCrop(this.shown()));
  readonly filtering = computed(() => this.search().trim() !== '' || this.filters().grade !== GRADE_ALL || this.filters().categoryId !== undefined);
  /** GET /retail-prices sends no crop picture; the crop master is its only source. */
  private readonly pictures = computed(() => new Map(this.store.crops().map((c) => [c.id, c.imageUrl ?? null])));

  readonly t = prt;

  constructor() {
    this.store.loadCrops();
    effect(
      () => {
        const { grade, categoryId } = this.filters();
        const query = toRetailListFilters({ grade, categoryId });
        untracked(() => this.list.load((cursor) => this.api.retailPrices({ ...query, cursor })));
      },
      { allowSignalWrites: true },
    );
  }

  card(group: RetailCropGroup): CropCardView {
    const view = retailCropCardView(group, this.access);
    return {
      id: group.cropId,
      cropName: group.cropName,
      categoryName: group.categoryName,
      imageUrl: this.pictures().get(group.cropId) ?? null,
      dateLine: view.dateLine,
      cells: view.cells,
      badge:
        view.badge === null
          ? null
          : view.badge === 'above'
            ? { label: prt('pricingRetail.badge.above'), tone: 'err' }
            : { label: prt('pricingRetail.badge.within'), tone: 'ok' },
      actions: [
        { key: 'details', label: prt('pricingRetail.cropCard.details') },
        ...(this.access.canEditRetail ? [{ key: 'edit', label: prt('pricingRetail.edit.button') }] : []),
      ],
    };
  }

  apply(next: CeilingFilterState): void {
    this.filters.set(next);
    this.sheet.set(false);
  }

  edit(group: RetailCropGroup): void {
    this.nav.go({ view: 'edit-retail', cropId: group.cropId });
  }

  breakdown(group: RetailCropGroup): void {
    this.store.breakdownRow.set(group.primaryRow);
    this.nav.go({ view: 'breakdown' });
  }
}
