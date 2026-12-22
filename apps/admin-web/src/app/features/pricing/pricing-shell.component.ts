import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, type OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { BulkUpdateComponent } from './bulk-update.component';
import { CategoriesGradesComponent } from './categories-grades.component';
import { EditRetailPriceComponent } from './edit-retail-price.component';
import { FairPriceListComponent } from './fair-price-list.component';
import { MarketPricingDashboardComponent } from './market-pricing-dashboard.component';
import {
  INITIAL_PRICING_RECORDS,
  MarketPricingOverviewComponent,
  type PricingOverviewRecord,
} from './market-pricing-overview.component';
import { PriceBreakdownComponent } from './price-breakdown.component';
import { PriceHistoryComponent } from './price-history.component';
import { RetailPricingComponent } from './retail-pricing.component';
import { SetFairPriceCeilingComponent } from './set-fair-price-ceiling.component';

export type PricingTab =
  | 'dashboard'
  | 'overview'
  | 'fair-prices'
  | 'set-ceiling'
  | 'bulk-update'
  | 'retail-prices'
  | 'history'
  | 'edit-price'
  | 'breakdown'
  | 'categories-grades';

@Component({
  selector: 'tohfa-pricing-shell',
  standalone: true,
  imports: [
    CommonModule,
    MarketPricingDashboardComponent,
    MarketPricingOverviewComponent,
    CategoriesGradesComponent,
    EditRetailPriceComponent,
    PriceBreakdownComponent,
    FairPriceListComponent,
    SetFairPriceCeilingComponent,
    BulkUpdateComponent,
    RetailPricingComponent,
    PriceHistoryComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .subpage-nav-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding-bottom: 16px;
        margin-bottom: 24px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
        flex-wrap: wrap;
      }

      .back-dashboard-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 8px 14px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .back-dashboard-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        border-color: var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-amber, #e48932);
      }

      .back-dashboard-btn .material-symbols-outlined {
        font-size: 18px;
      }

      .subpage-tabs {
        display: flex;
        gap: 8px;
      }

      .tab-btn {
        padding: 8px 16px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .tab-btn:hover {
        color: var(--tohfa-ink, #1d2420);
        border-color: var(--tohfa-strong-border, #c7bfa9);
      }

      .tab-btn.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border-color: var(--tohfa-amber, #e48932);
      }
    `,
  ],
  template: `
    <!-- Sub-navigation shown ONLY when in legacy tabs -->
    <div class="subpage-nav-bar" *ngIf="showLegacyNavbar()">
      <button class="back-dashboard-btn" (click)="activeTab.set('dashboard')">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        <span>Back to Market & Pricing Dashboard</span>
      </button>

      <div class="subpage-tabs">
        <button
          class="tab-btn"
          [class.active]="activeTab() === 'fair-prices'"
          (click)="activeTab.set('fair-prices')"
        >
          Fair Price Ceilings
        </button>

        <button
          *ngIf="canBulkUpdate()"
          class="tab-btn"
          [class.active]="activeTab() === 'bulk-update'"
          (click)="activeTab.set('bulk-update')"
        >
          Bulk Update
        </button>

        <button
          class="tab-btn"
          [class.active]="activeTab() === 'retail-prices'"
          (click)="activeTab.set('retail-prices')"
        >
          Retail Pricing
        </button>

        <button
          class="tab-btn"
          [class.active]="activeTab() === 'history'"
          (click)="activeTab.set('history')"
        >
          Price History
        </button>
      </div>
    </div>

    <!-- Tab / Screen Contents -->
    <div class="tab-content">
      <!-- 1. Main Dashboard -->
      <tohfa-market-pricing-dashboard
        *ngIf="activeTab() === 'dashboard'"
        (navigateTab)="goToTab($event)"
        (openBulkUpdate)="goToTab('bulk-update')"
      ></tohfa-market-pricing-dashboard>

      <!-- 2. Market & Pricing Overview (Screen 1 & Modal Screen 2) -->
      <tohfa-market-pricing-overview
        *ngIf="activeTab() === 'overview'"
        [initialRecords]="pricingRecords()"
        (back)="handleBackToDashboard()"
        (editPrice)="onNavigateToEditPrice($event)"
        (breakdown)="onNavigateToBreakdown($event)"
      ></tohfa-market-pricing-overview>

      <!-- 3. Edit Retail Price (Screen 3) -->
      <tohfa-edit-retail-price
        *ngIf="activeTab() === 'edit-price'"
        [record]="selectedRecord()"
        (cancel)="activeTab.set('overview')"
        (saved)="onSaveRetailPrice($event)"
      ></tohfa-edit-retail-price>

      <!-- 4. Price Breakdown (Screen 4) -->
      <tohfa-price-breakdown
        *ngIf="activeTab() === 'breakdown'"
        [record]="selectedRecord()"
        (back)="activeTab.set('overview')"
      ></tohfa-price-breakdown>

      <!-- Fair Price Ceilings -->
      <tohfa-fair-price-list
        *ngIf="activeTab() === 'fair-prices'"
        (back)="handleBackToDashboard()"
        (openSetCeiling)="activeTab.set('set-ceiling')"
      ></tohfa-fair-price-list>

      <!-- Set Fair Price Ceiling -->
      <tohfa-set-fair-price-ceiling
        *ngIf="activeTab() === 'set-ceiling'"
        (cancel)="activeTab.set('fair-prices')"
        (saved)="activeTab.set('fair-prices')"
      ></tohfa-set-fair-price-ceiling>

      <!-- Bulk Update Ceilings (3-step wizard) -->
      <tohfa-bulk-update
        *ngIf="activeTab() === 'bulk-update' && canBulkUpdate()"
        (cancel)="handleBackToDashboard()"
        (completed)="activeTab.set('fair-prices')"
      ></tohfa-bulk-update>

      <!-- Retail Price Management (Screen 3) -->
      <tohfa-retail-pricing
        *ngIf="activeTab() === 'retail-prices'"
        (back)="handleBackToDashboard()"
      ></tohfa-retail-pricing>

      <!-- Price History & Counter-Offers (Screen 4) -->
      <tohfa-price-history
        *ngIf="activeTab() === 'history'"
        (back)="handleBackToDashboard()"
      ></tohfa-price-history>

      <!-- Categories & Grades (Screen 1 & 2) -->
      <tohfa-categories-grades
        *ngIf="activeTab() === 'categories-grades'"
        (back)="handleBackToDashboard()"
      ></tohfa-categories-grades>
    </div>
  `,
})
export class PricingShellComponent implements OnInit {
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly fromDashboard = signal(false);
  readonly activeTab = signal<PricingTab>('dashboard');
  readonly pricingRecords = signal<PricingOverviewRecord[]>(INITIAL_PRICING_RECORDS);
  readonly selectedRecord = signal<PricingOverviewRecord>(INITIAL_PRICING_RECORDS[0]!);

  ngOnInit(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        this.fromDashboard.set(params.get('from') === 'dashboard');
        const tab = params.get('tab') as PricingTab | null;
        if (
          tab === 'dashboard' ||
          tab === 'overview' ||
          tab === 'fair-prices' ||
          tab === 'set-ceiling' ||
          tab === 'bulk-update' ||
          tab === 'retail-prices' ||
          tab === 'history' ||
          tab === 'categories-grades'
        ) {
          this.activeTab.set(tab);
        } else if (!tab) {
          this.activeTab.set('dashboard');
        }
      });
  }

  goToTab(tab: PricingTab): void {
    this.activeTab.set(tab);
    if (tab === 'dashboard') {
      void this.router.navigate(['/pricing']);
      return;
    }
    void this.router.navigate(['/pricing'], { queryParams: { tab } });
  }

  handleBackToDashboard(): void {
    if (this.fromDashboard()) {
      void this.router.navigate(['/dashboard']);
      return;
    }
    this.goToTab('dashboard');
  }

  readonly showLegacyNavbar = computed(() => false);

  canBulkUpdate(): boolean {
    return this.rbac.can('pricing.fair_price.bulk_update');
  }

  onNavigateToEditPrice(record: PricingOverviewRecord): void {
    this.selectedRecord.set(record);
    this.activeTab.set('edit-price');
  }

  onNavigateToBreakdown(record: PricingOverviewRecord): void {
    this.selectedRecord.set(record);
    this.activeTab.set('breakdown');
  }

  onSaveRetailPrice(event: { recordId: string; newPrice: number; reason: string }): void {
    this.pricingRecords.update((records) =>
      records.map((r) => {
        if (r.id !== event.recordId) return r;
        const diff = r.fairPriceCeiling - event.newPrice;
        const status: PricingOverviewRecord['status'] =
          diff >= 0 ? 'COMPLIANT' : 'ACTION_REQUIRED';
        return {
          ...r,
          retailPrice: event.newPrice,
          status,
          lastUpdated: '14 Oct 2026, 12:00',
        };
      })
    );
    this.activeTab.set('overview');
  }
}
