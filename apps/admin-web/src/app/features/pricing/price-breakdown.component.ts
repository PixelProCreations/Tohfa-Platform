import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { PricingOverviewRecord } from './market-pricing-overview.component';

@Component({
  selector: 'tohfa-price-breakdown',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .breakdown-container {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }

      /* Header */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .header-title-group {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .tag-badge {
        width: 42px;
        height: 42px;
        background: #fdf3dc;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid #fae1b8;
        color: var(--tohfa-amber, #e48932);
      }

      .page-title {
        font-size: 24px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0;
        letter-spacing: -0.3px;
      }

      .back-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 7px 14px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .back-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber-border, #f6d9b3);
      }

      .back-btn .material-symbols-outlined {
        font-size: 18px;
      }

      /* Grid Layout */
      .layout-grid {
        display: grid;
        grid-template-columns: 1.15fr 1fr;
        gap: 24px;
        align-items: flex-start;
      }

      @media (max-width: 960px) {
        .layout-grid {
          grid-template-columns: 1fr;
        }
      }

      .left-column {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }

      /* Strip Card Styles */
      .strip-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .card-strip-header {
        background: #fdf3dc;
        padding: 13px 18px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14.5px;
        font-weight: 700;
        color: #85531b;
      }

      .card-strip-header .material-symbols-outlined {
        font-size: 18px;
        color: #85531b;
      }

      .card-strip-body {
        padding: 4px 18px;
      }

      .detail-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 0;
        border-bottom: 1px solid #f2eee6;
        font-size: 13.5px;
      }

      .detail-row:last-child {
        border-bottom: none;
      }

      .detail-label {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .detail-val {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .detail-val.muted {
        color: #8c9b92;
        font-weight: 600;
      }

      /* Card 3: Calculation details */
      .calc-body {
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .calc-info-box {
        display: flex;
        align-items: center;
        gap: 10px;
        background: #f5f4ef;
        border: 1px solid #e7e4dc;
        border-radius: 8px;
        padding: 12px 16px;
        font-size: 13px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .calc-info-box .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .validation-highlight-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        background: #fdf3dc;
        border: 1px solid #fae1b8;
        border-radius: 8px;
        padding: 12px 18px;
        font-size: 13.5px;
      }

      .val-title {
        font-weight: 700;
        color: #85531b;
      }

      .val-text {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      /* Card 4: History */
      .history-body {
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .history-entry {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding-bottom: 12px;
        border-bottom: 1px solid #f2eee6;
      }

      .entry-meta {
        font-size: 12px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .entry-desc {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .history-footnote {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
        margin-top: 4px;
        line-height: 1.4;
      }

      .history-footnote .material-symbols-outlined {
        font-size: 16px;
        color: var(--tohfa-slate, #7a8a80);
        margin-top: 1px;
      }
    `,
  ],
  template: `
    <div class="breakdown-container">
      <!-- Header -->
      <div class="page-header">
        <div class="header-title-group">
          <button
            type="button"
            class="back-btn"
            style="width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 9px;"
            (click)="back.emit()"
            aria-label="Back to Market & Pricing Overview"
          >
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <div class="tag-badge">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
              <line x1="7" y1="7" x2="7.01" y2="7" />
            </svg>
          </div>
          <h1 class="page-title">Breakdown: {{ record.cropName }} · {{ record.grade }}</h1>
        </div>
      </div>

      <!-- 2-Column Grid -->
      <div class="layout-grid">
        <!-- Left Column: Price inputs & Calculation details -->
        <div class="left-column">
          <!-- Card: 2 · Price inputs -->
          <div class="strip-card">
            <div class="card-strip-header">
              <span class="material-symbols-outlined" aria-hidden="true">payments</span>
              <span>2 · Price inputs</span>
            </div>
            <div class="card-strip-body">
              <div class="detail-row">
                <span class="detail-label">Farmer purchase price</span>
                <span class="detail-val">
                  ₹{{ (record.farmerPurchasePrice || 42.0).toFixed(2) }}/kg
                </span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Recorded cost components</span>
                <span class="detail-val muted">Unavailable</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Applicable markup rule</span>
                <span class="detail-val muted">Not configured</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Retail price</span>
                <span class="detail-val">
                  {{ record.retailPrice !== null ? '₹' + record.retailPrice.toFixed(2) + '/kg' : 'None' }}
                </span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Fair price ceiling</span>
                <span class="detail-val">₹{{ record.fairPriceCeiling.toFixed(2) }}/kg</span>
              </div>
            </div>
          </div>

          <!-- Card: 3 · Calculation details -->
          <div class="strip-card">
            <div class="card-strip-header">
              <span class="material-symbols-outlined" aria-hidden="true">calculate</span>
              <span>3 · Calculation details</span>
            </div>
            <div class="calc-body">
              <div class="calc-info-box">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <span>The markup formula and cost inputs are not confirmed, so no price is calculated.</span>
              </div>

              <div class="validation-highlight-box">
                <span class="val-title">Validation</span>
                <span class="val-text">
                  (₹{{ record.fairPriceCeiling.toFixed(2) }}/kg) Retail price within the ceiling
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- Right Column: 4 · History -->
        <div class="strip-card">
          <div class="card-strip-header">
            <span class="material-symbols-outlined" aria-hidden="true">history</span>
            <span>4 · History</span>
          </div>
          <div class="history-body">
            <div class="history-entry">
              <span class="entry-meta">11 Oct 2026, 10:00 · Demo TOHFA Admin</span>
              <span class="entry-desc">
                Retail ₹{{ ((record.retailPrice || 55) - 3).toFixed(2) }}/kg to ₹{{ (record.retailPrice || 55).toFixed(2) }}/kg. Regular review (demo)
              </span>
            </div>

            <div class="history-entry">
              <span class="entry-meta">5 Apr 2026, 10:00 · Demo TOHFA Admin</span>
              <span class="entry-desc">
                Retail — to ₹{{ ((record.retailPrice || 55) - 3).toFixed(2) }}/kg. Initial retail price (demo)
              </span>
            </div>

            <div class="history-footnote">
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
              <span>Earlier pricing inputs and calculated values are not recorded, because no formula has been confirmed.</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class PriceBreakdownComponent {
  @Input({ required: true }) record!: PricingOverviewRecord;
  @Output() back = new EventEmitter<void>();
}
