import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { PricingOverviewRecord } from './market-pricing-overview.component';

@Component({
  selector: 'tohfa-edit-retail-price',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .edit-container {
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
        grid-template-columns: 1fr 380px;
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
        padding: 11px 0;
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

      /* Form Card */
      .form-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 20px 22px;
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .field-group {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .field-label {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .required-star {
        color: #b3261e;
      }

      .input-wrapper-unit {
        position: relative;
        display: flex;
        align-items: center;
      }

      .text-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 10px 48px 10px 14px;
        font-family: inherit;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        transition: border-color 0.15s ease;
      }

      .text-input:focus {
        border-color: var(--tohfa-amber, #e48932);
        box-shadow: 0 0 0 2px rgba(228, 137, 50, 0.15);
      }

      .input-unit-suffix {
        position: absolute;
        right: 14px;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .disabled-input-box {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #f7f5ee;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 10px 14px;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        font-weight: 500;
      }

      .disabled-input-box .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .textarea-wrapper {
        position: relative;
      }

      .textarea-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 10px 14px 28px;
        font-family: inherit;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        min-height: 90px;
        resize: vertical;
        transition: border-color 0.15s ease;
      }

      .textarea-input:focus {
        border-color: var(--tohfa-amber, #e48932);
        box-shadow: 0 0 0 2px rgba(228, 137, 50, 0.15);
      }

      .char-counter {
        position: absolute;
        bottom: 8px;
        right: 12px;
        font-size: 11.5px;
        color: var(--tohfa-slate, #7a8a80);
      }

      /* Right Column Preview Card */
      .preview-body {
        padding: 6px 18px 18px;
      }

      .preview-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 0;
        border-bottom: 1px solid #f2eee6;
        font-size: 13.5px;
      }

      .preview-row:last-of-type {
        border-bottom: none;
        margin-bottom: 12px;
      }

      .banner-info {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #fdf3dc;
        border: 1px solid #fae1b8;
        border-radius: 8px;
        padding: 10px 14px;
        margin-bottom: 10px;
        font-size: 12.5px;
        font-weight: 600;
        color: #85531b;
      }

      .banner-info .material-symbols-outlined {
        font-size: 18px;
      }

      .banner-check {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #e6f5ed;
        border: 1px solid #c0e8d3;
        border-radius: 8px;
        padding: 10px 14px;
        font-size: 12.5px;
        font-weight: 600;
        color: #1e8e5a;
      }

      .banner-check .material-symbols-outlined {
        font-size: 18px;
      }

      .banner-danger {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #fdecec;
        border: 1px solid #f8c9c7;
        border-radius: 8px;
        padding: 10px 14px;
        font-size: 12.5px;
        font-weight: 600;
        color: #b3261e;
      }

      .banner-danger .material-symbols-outlined {
        font-size: 18px;
      }

      /* Footer Buttons */
      .page-footer-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 12px;
        margin-top: 10px;
      }

      .btn-save {
        padding: 11px 26px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 9px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-save:hover:not(:disabled) {
        background: #c97420;
      }

      .btn-save:disabled {
        background: #f6d9b3;
        color: #ffffff;
        cursor: not-allowed;
      }

      .btn-cancel {
        padding: 11px 24px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-cancel:hover {
        background: #f7f5ee;
        border-color: #c7bfa9;
      }
    `,
  ],
  template: `
    <div class="edit-container">
      <!-- Header -->
      <div class="page-header">
        <div class="header-title-group">
          <button
            type="button"
            class="back-btn"
            style="width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 9px;"
            (click)="cancel.emit()"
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
          <h1 class="page-title">Edit Retail Price</h1>
        </div>
      </div>

      <!-- 2-Column Grid -->
      <div class="layout-grid">
        <!-- Left Column: Details & Form -->
        <div class="left-column">
          <!-- Card: Retail price details -->
          <div class="strip-card">
            <div class="card-strip-header">
              <span>Retail price details</span>
            </div>
            <div class="card-strip-body">
              <div class="detail-row">
                <span class="detail-label">Product / crop</span>
                <span class="detail-val">{{ record.cropName }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Category</span>
                <span class="detail-val">{{ record.category }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Grade</span>
                <span class="detail-val">{{ record.grade }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Pricing unit</span>
                <span class="detail-val">{{ record.pricingUnit || '₹/kg' }}</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Current retail price</span>
                <span class="detail-val">
                  {{ record.retailPrice !== null ? '₹' + record.retailPrice.toFixed(2) + '/kg' : 'None' }}
                </span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Applicable ceiling</span>
                <span class="detail-val">₹{{ record.fairPriceCeiling.toFixed(2) }}/kg</span>
              </div>
              <div class="detail-row">
                <span class="detail-label">Current effective date</span>
                <span class="detail-val">{{ record.lastUpdated }}</span>
              </div>
            </div>
          </div>

          <!-- Card: Input Form -->
          <div class="form-card">
            <div class="field-group">
              <label class="field-label">
                New retail price (₹) <span class="required-star">*</span>
              </label>
              <div class="input-wrapper-unit">
                <input
                  type="number"
                  step="0.5"
                  class="text-input"
                  placeholder="Enter new retail price"
                  [ngModel]="newPrice()"
                  (ngModelChange)="onPriceChange($event)"
                />
                <span class="input-unit-suffix">₹/kg</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">Effective from 🔒</label>
              <div class="disabled-input-box">
                <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
                <span>Immediately (14 Oct 2026)</span>
              </div>
            </div>

            <div class="field-group">
              <label class="field-label">
                Change reason <span class="required-star">*</span>
              </label>
              <div class="textarea-wrapper">
                <textarea
                  class="textarea-input"
                  maxlength="500"
                  placeholder="Enter the reason for price change..."
                  [ngModel]="changeReason()"
                  (ngModelChange)="changeReason.set($event)"
                ></textarea>
                <span class="char-counter">{{ changeReason().length }}/500</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Right Column: Price Impact Preview -->
        <div class="strip-card">
          <div class="card-strip-header">
            <span class="material-symbols-outlined" aria-hidden="true">bar_chart</span>
            <span>Price impact preview</span>
          </div>
          <div class="preview-body">
            <div class="preview-row">
              <span class="detail-label">Current retail price</span>
              <span class="detail-val">
                {{ record.retailPrice !== null ? '₹' + record.retailPrice.toFixed(2) + '/kg' : '—' }}
              </span>
            </div>

            <div class="preview-row">
              <span class="detail-label">Proposed retail price</span>
              <span class="detail-val">
                {{ parsedPrice() !== null ? '₹' + parsedPrice()!.toFixed(2) + '/kg' : '—' }}
              </span>
            </div>

            <div class="preview-row">
              <span class="detail-label">Applicable ceiling</span>
              <span class="detail-val">₹{{ record.fairPriceCeiling.toFixed(2) }}/kg</span>
            </div>

            <div class="preview-row">
              <span class="detail-label">Difference (ceiling minus proposed)</span>
              <span class="detail-val">
                <ng-container *ngIf="difference() !== null">
                  <span *ngIf="difference()! >= 0" style="color: #1e8e5a;">
                    ₹{{ difference()!.toFixed(2) }} below
                  </span>
                  <span *ngIf="difference()! < 0" style="color: #b3261e;">
                    Over by ₹{{ (-difference()!).toFixed(2) }}
                  </span>
                </ng-container>
                <span *ngIf="difference() === null" style="color: #8c9b92;">—</span>
              </span>
            </div>

            <!-- Notice 1 -->
            <div class="banner-info" *ngIf="parsedPrice() === null">
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
              <span>Enter the new retail price.</span>
            </div>

            <!-- Notice 2 -->
            <div class="banner-check" *ngIf="parsedPrice() === null || (parsedPrice() !== null && parsedPrice()! <= record.fairPriceCeiling)">
              <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
              <span>Must not exceed ₹{{ record.fairPriceCeiling.toFixed(2) }}/kg ceiling</span>
            </div>

            <div class="banner-danger" *ngIf="parsedPrice() !== null && parsedPrice()! > record.fairPriceCeiling">
              <span class="material-symbols-outlined" aria-hidden="true">warning</span>
              <span>Proposed price exceeds the ceiling of ₹{{ record.fairPriceCeiling.toFixed(2) }}/kg!</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Actions -->
      <div class="page-footer-actions">
        <button
          class="btn-save"
          [disabled]="!isValid()"
          (click)="onSave()"
        >
          Save Retail Price
        </button>
        <button class="btn-cancel" (click)="cancel.emit()">Cancel</button>
      </div>
    </div>
  `,
})
export class EditRetailPriceComponent {
  @Input({ required: true }) record!: PricingOverviewRecord;
  @Output() cancel = new EventEmitter<void>();
  @Output() saved = new EventEmitter<{ recordId: string; newPrice: number; reason: string }>();

  readonly newPrice = signal<string>('');
  readonly changeReason = signal<string>('');

  readonly parsedPrice = computed(() => {
    const val = parseFloat(this.newPrice());
    return isNaN(val) ? null : val;
  });

  readonly difference = computed(() => {
    const p = this.parsedPrice();
    if (p === null) return null;
    return this.record.fairPriceCeiling - p;
  });

  readonly isValid = computed(() => {
    const p = this.parsedPrice();
    const reason = this.changeReason().trim();
    return p !== null && p > 0 && reason.length > 0;
  });

  onPriceChange(val: string): void {
    this.newPrice.set(val);
  }

  onSave(): void {
    if (!this.isValid()) return;
    this.saved.emit({
      recordId: this.record.id,
      newPrice: this.parsedPrice()!,
      reason: this.changeReason().trim(),
    });
  }
}
