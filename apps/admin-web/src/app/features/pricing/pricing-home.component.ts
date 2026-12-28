/** Market & Pricing home, the Super Admin layout: 4 figures, set / bulk update, recent changes and quick actions. */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Resource } from '../produce/produce.resource';
import { pendingListingCount, type AdminListingPage } from './pricing-listings.logic';
import { dayText, gradeLabel, noValue, priceText } from './pricing-ceiling.logic';
import { derivePricingHomeKpis, RECENT_CHANGE_WINDOW_DAYS, recentCeilingChanges, toFairPriceRow, toRetailPriceRow, todayInIndia } from './pricing-mappers.logic';
import { PricingEmptyComponent, PricingGateComponent, PricingHeaderComponent } from './pricing-parts.component';
import { PagedList } from './pricing.resource';
import { PERM, type PricingView } from './pricing-views.logic';
import { PricingNav } from './pricing.nav';
import { PricingService } from './pricing.service';
import { PricingStore } from './pricing.store';
import { prt, type PricingStringKey } from './pricing.strings';
import type { FairPriceDto, RetailPriceDto } from './pricing.types';

/** How many recent changes the design draws: a layout size, not a business threshold. */
const RECENT_ROWS = 3;

interface QuickAction {
  view: PricingView;
  label: PricingStringKey;
  icon: string;
  code: string;
}

const QUICK_ACTIONS: readonly QuickAction[] = [
  { view: 'fair-prices', label: 'pricingCeiling.sa.fairPrices', icon: 'sell', code: PERM.fairView },
  { view: 'retail-prices', label: 'pricingCeiling.sa.manageRetail', icon: 'payments', code: PERM.retailView },
  { view: 'listings', label: 'pricingCeiling.sa.listingsQueue', icon: 'checklist', code: PERM.listingView },
  { view: 'history', label: 'pricingCeiling.sa.priceHistoryCounterOffer', icon: 'history', code: PERM.fairView },
];

@Component({
  selector: 'tohfa-pr-home',
  standalone: true,
  imports: [PricingHeaderComponent, PricingEmptyComponent, PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../community/community-shared.css', '../produce/produce-shared.css', './pricing-shared.css'],
  template: `
    <tohfa-pr-header [title]="t('pricingCeiling.sa.title')" [subtitle]="t('pricingCeiling.home.subtitle')">
      <button type="button" class="btn" (click)="open('fair-prices')">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        <span>{{ t('pricingCeiling.sa.filter') }}</span>
      </button>
    </tohfa-pr-header>

    <div class="ck-stat-grid">
      <div class="ck-stat">
        <div class="ck-stat-meta">
          <p class="ck-stat-value">{{ figure(kpis().activeFairPrices) }}</p>
          <p class="ck-stat-label">{{ t('pricingCeiling.sa.kpiActiveCeilings') }}</p>
          <p class="caption pc-flush">{{ t('pricingCeiling.sa.subActiveCeilings') }}</p>
        </div>
        <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">sell</span></span>
      </div>
      <div class="ck-stat tone-ok">
        <div class="ck-stat-meta">
          <p class="ck-stat-value">{{ figure(kpis().retailPriceRecords) }}</p>
          <p class="ck-stat-label">{{ t('pricingCeiling.sa.kpiRetailPrices') }}</p>
          <p class="caption pc-flush">{{ t('pricingCeiling.sa.subRetailPrices') }}</p>
        </div>
        <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">payments</span></span>
      </div>
      <button type="button" class="ck-stat tone-purple" [disabled]="!canListings" data-testid="pricing.kpi.pending" (click)="open('listings')">
        <div class="ck-stat-meta">
          <p class="ck-stat-value">{{ figure(pending()) }}</p>
          <p class="ck-stat-label">{{ t('pricingCeiling.sa.kpiPendingReviews') }}</p>
          <p class="caption pc-flush">{{ t('pricingCeiling.sa.subPendingReviews') }}</p>
        </div>
        <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">pending_actions</span></span>
      </button>
      <div class="ck-stat tone-info">
        <div class="ck-stat-meta">
          <p class="ck-stat-value">{{ figure(kpis().recentChanges7d) }}</p>
          <p class="ck-stat-label">{{ t('pricingCeiling.sa.kpiRecentChanges') }}</p>
          <p class="caption pc-flush">{{ t('pricingCeiling.sa.subRecentChanges') }}</p>
        </div>
        <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">trending_up</span></span>
      </div>
    </div>

    @if (canSet || canBulk) {
      <div class="pr-actions">
        @if (canSet) {
          <button type="button" class="btn btn-primary" (click)="open('set-ceiling')">{{ t('pricingCeiling.sa.setFairPriceCeiling') }}</button>
        }
        @if (canBulk) {
          <button type="button" class="btn" (click)="open('bulk-update')">{{ t('pricingCeiling.sa.bulkUpdateCeilings') }}</button>
        }
      </div>
    }

    <section class="ck-panel pr-block">
      <div class="ck-panel-head">
        <h2>{{ t('pricingCeiling.sa.recentPriceChanges') }}</h2>
        <button type="button" class="link-btn" (click)="open('history')">{{ t('pricingCeiling.sa.viewAll') }}</button>
      </div>
      <div class="ck-panel-body">
        <tohfa-pr-gate [ready]="fair.complete()" [error]="fair.error()" (retry)="fair.reload()"></tohfa-pr-gate>
        @if (fair.complete()) {
          @if (recent().length === 0) {
            <tohfa-pr-empty [title]="t('pricingCeiling.sa.recentChanges.empty', { days: windowDays })"></tohfa-pr-empty>
          } @else {
            <div class="pr-table-wrap">
              <table class="pr-table">
                <tbody>
                  @for (row of recent(); track row.id) {
                    <tr>
                      <td>
                        <strong>{{ row.cropName ?? dash }}</strong>
                        <p class="pr-line">{{ gradeLabel(row.grade) }}</p>
                      </td>
                      <!-- The previous price and the change are not in this read, so they stay the dash (mobile). -->
                      <td class="num">
                        <strong>{{ priceText(row.ceilingPrice) }}</strong>
                        <p class="pr-line">{{ dash }}</p>
                      </td>
                      <td class="num">{{ dash }}</td>
                      <td class="num">{{ dayText(row.effectiveFrom) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </div>
    </section>

    <h2 class="section-title">{{ t('pricingCeiling.home.quick.title') }}</h2>
    <div class="pr-quick">
      @for (a of actions; track a.view) {
        <button type="button" class="pc-card-button" (click)="open(a.view)">
          <span class="ck-stat-icon"><span class="material-symbols-outlined" aria-hidden="true">{{ a.icon }}</span></span>
          <span class="pc-card-button-main name">{{ t(a.label) }}</span>
          <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
        </button>
      }
    </div>
  `,
})
export class PricingHomeComponent {
  private readonly api = inject(PricingService);
  private readonly nav = inject(PricingNav);
  private readonly can = inject(PricingStore).can;
  private readonly today = todayInIndia();

  readonly canSet = this.can(PERM.fairSet) && this.can(PERM.fairBulk);
  readonly canBulk = this.can(PERM.fairBulk);
  readonly canListings = this.can(PERM.listingView);
  readonly actions = QUICK_ACTIONS.filter((a) => this.can(a.code));

  readonly fair = new PagedList<FairPriceDto>(true);
  private readonly retail = new PagedList<RetailPriceDto>(true);
  private readonly listings = new Resource<AdminListingPage>();

  private readonly fairRows = computed(() => this.fair.items().map((dto) => toFairPriceRow(dto, this.today)));
  readonly recent = computed(() => recentCeilingChanges(this.fairRows(), this.today, RECENT_ROWS));
  readonly kpis = computed(() =>
    derivePricingHomeKpis({
      fair: this.fairRows(),
      fairComplete: this.fair.complete() && this.fair.error() === null,
      retail: this.retail.items().map(toRetailPriceRow),
      retailComplete: this.retail.complete() && this.retail.error() === null,
      today: this.today,
    }),
  );
  /** The server's own count over the whole queue, so one row is enough. */
  readonly pending = computed(() => pendingListingCount(this.listings.data(), this.listings.error()));

  readonly t = prt;
  readonly dash = noValue();
  readonly windowDays = RECENT_CHANGE_WINDOW_DAYS;
  readonly gradeLabel = gradeLabel;
  readonly priceText = priceText;
  readonly dayText = dayText;

  constructor() {
    this.fair.load((cursor) => this.api.fairPrices({ cursor }));
    if (this.can(PERM.retailView)) this.retail.load((cursor) => this.api.retailPrices({ cursor }));
    if (this.canListings) this.listings.load('pending', () => this.api.pendingListings(undefined, 1));
  }

  figure(value: number | null): string {
    return value === null ? this.dash : String(value);
  }

  open(view: PricingView): void {
    this.nav.go({ view });
  }
}
