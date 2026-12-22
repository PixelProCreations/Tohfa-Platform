import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'tohfa-set-fair-price-ceiling',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .set-ceiling-container {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }

      /* Header */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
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
        flex-shrink: 0;
      }

      .title-subtitle {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .page-title {
        font-size: 24px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0;
        letter-spacing: -0.3px;
      }

      .page-subtitle {
        font-size: 13px;
        color: var(--tohfa-slate, #5c6b63);
        margin: 0;
      }

      .back-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 9px 15px;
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

      /* Form Card */
      .form-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 16px;
        padding: 26px 28px;
        display: flex;
        flex-direction: column;
        gap: 22px;
      }

      /* Crop Selector Box */
      .crop-selector-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 14px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        cursor: pointer;
        transition: border-color 0.15s ease;
      }

      .crop-selector-box:hover {
        border-color: var(--tohfa-amber, #e48932);
      }

      .crop-info-left {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .crop-icon-badge {
        width: 44px;
        height: 44px;
        background: #fdf3dc;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .crop-text-group {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .crop-main-name {
        font-size: 16px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .crop-sub-label {
        font-size: 12px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .selector-chevron {
        color: var(--tohfa-slate, #5c6b63);
        font-size: 22px;
      }

      /* Two Columns Row */
      .two-col-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
      }

      @media (max-width: 680px) {
        .two-col-grid {
          grid-template-columns: 1fr;
        }
      }

      .form-group {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .field-label {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .required-star {
        color: #b3261e;
      }

      .select-wrapper {
        position: relative;
        width: 100%;
      }

      .form-select {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 12px 38px 12px 14px;
        font-family: inherit;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        appearance: none;
        -webkit-appearance: none;
        cursor: pointer;
        transition: border-color 0.15s ease;
      }

      .form-select:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .select-chevron {
        position: absolute;
        right: 14px;
        top: 50%;
        transform: translateY(-50%);
        pointer-events: none;
        color: var(--tohfa-slate, #5c6b63);
        font-size: 20px;
      }

      .form-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 12px 14px;
        font-family: inherit;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        box-sizing: border-box;
        transition: border-color 0.15s ease;
      }

      .form-input:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      /* Frequency Radio Grid */
      .frequency-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
      }

      @media (max-width: 600px) {
        .frequency-grid {
          grid-template-columns: 1fr;
        }
      }

      .freq-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 14px 18px;
        display: flex;
        align-items: center;
        gap: 12px;
        cursor: pointer;
        transition: all 0.15s ease;
        user-select: none;
      }

      .freq-card:hover {
        border-color: var(--tohfa-amber, #e48932);
      }

      .freq-card.selected {
        background: #fdf3dc;
        border-color: var(--tohfa-amber, #e48932);
      }

      .radio-circle {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 2px solid var(--tohfa-slate, #9ca3af);
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }

      .freq-card.selected .radio-circle {
        border-color: var(--tohfa-amber, #e48932);
      }

      .radio-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: var(--tohfa-amber, #e48932);
      }

      .freq-name {
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      /* Date & Time Input with Icons */
      .input-with-icon {
        position: relative;
        display: flex;
        align-items: center;
      }

      .input-icon-left {
        position: absolute;
        left: 14px;
        color: var(--tohfa-slate, #7a8a80);
        font-size: 19px;
        pointer-events: none;
      }

      .icon-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 12px 14px 12px 42px;
        font-family: inherit;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        box-sizing: border-box;
      }

      .icon-input:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      /* Textarea with Character Counter */
      .textarea-box {
        position: relative;
      }

      .reason-textarea {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 14px 14px 30px;
        font-family: inherit;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        min-height: 110px;
        box-sizing: border-box;
        resize: vertical;
      }

      .reason-textarea:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .char-counter {
        position: absolute;
        bottom: 10px;
        right: 14px;
        font-size: 12px;
        color: var(--tohfa-slate, #7a8a80);
      }

      /* Footer Buttons */
      .footer-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 12px;
        margin-top: 4px;
      }

      .btn-save {
        padding: 12px 28px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 10px;
        font-family: inherit;
        font-size: 14.5px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-save:hover {
        background: #c97420;
      }

      .btn-cancel {
        padding: 12px 26px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        font-family: inherit;
        font-size: 14.5px;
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
    <div class="set-ceiling-container">
      <!-- Page Header -->
      <div class="page-header">
        <div class="header-title-group">
          <button
            type="button"
            class="back-btn"
            style="width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 9px;"
            (click)="cancel.emit()"
            aria-label="Back to Fair Price Ceilings"
          >
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <div class="tag-badge">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
              <line x1="7" y1="7" x2="7.01" y2="7" />
            </svg>
          </div>
          <div class="title-subtitle">
            <h1 class="page-title">Set Fair Price Ceilings</h1>
            <p class="page-subtitle">Define or update the fair price ceiling for a crop, grade and frequency.</p>
          </div>
        </div>
      </div>

      <!-- Main Form Card -->
      <div class="form-card">
        <!-- Row 1: Crop Selector Box -->
        <div class="crop-selector-box" (click)="toggleCropSelect()">
          <div class="crop-info-left">
            <div class="crop-icon-badge">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#E45832" stroke-width="2.2">
                <circle cx="12" cy="14" r="8" />
                <path d="M12 6V3M9 5c1 1 3 1 3 1s2 0 3-1" stroke-linecap="round" />
              </svg>
            </div>
            <div class="crop-text-group">
              <span class="crop-main-name">{{ selectedCrop() }}</span>
              <span class="crop-sub-label">Crop</span>
            </div>
          </div>
          <span class="material-symbols-outlined selector-chevron">expand_more</span>
        </div>

        <!-- Row 2: Grade and Ceiling Amount -->
        <div class="two-col-grid">
          <div class="form-group">
            <label class="field-label">
              Grade <span class="required-star">*</span>
            </label>
            <div class="select-wrapper">
              <select
                class="form-select"
                [ngModel]="selectedGrade()"
                (ngModelChange)="selectedGrade.set($event)"
              >
                <option value="Grade 1 (G1)">Grade 1 (G1)</option>
                <option value="Grade 2 (G2)">Grade 2 (G2)</option>
                <option value="Grade 3 (G3)">Grade 3 (G3)</option>
              </select>
              <span class="material-symbols-outlined select-chevron">expand_more</span>
            </div>
          </div>

          <div class="form-group">
            <label class="field-label">
              Ceiling Amount (₹/kg) <span class="required-star">*</span>
            </label>
            <input
              type="number"
              class="form-input"
              placeholder="150"
              [ngModel]="ceilingAmount()"
              (ngModelChange)="ceilingAmount.set($event)"
            />
          </div>
        </div>

        <!-- Row 3: Frequency Pills -->
        <div class="form-group">
          <label class="field-label">
            Frequency <span class="required-star">*</span>
          </label>
          <div class="frequency-grid">
            <!-- Daily -->
            <div
              class="freq-card"
              [class.selected]="frequency() === 'Daily'"
              (click)="frequency.set('Daily')"
            >
              <div class="radio-circle">
                <div class="radio-dot" *ngIf="frequency() === 'Daily'"></div>
              </div>
              <span class="freq-name">Daily</span>
            </div>

            <!-- Weekly -->
            <div
              class="freq-card"
              [class.selected]="frequency() === 'Weekly'"
              (click)="frequency.set('Weekly')"
            >
              <div class="radio-circle">
                <div class="radio-dot" *ngIf="frequency() === 'Weekly'"></div>
              </div>
              <span class="freq-name">Weekly</span>
            </div>

            <!-- Monthly -->
            <div
              class="freq-card"
              [class.selected]="frequency() === 'Monthly'"
              (click)="frequency.set('Monthly')"
            >
              <div class="radio-circle">
                <div class="radio-dot" *ngIf="frequency() === 'Monthly'"></div>
              </div>
              <span class="freq-name">Monthly</span>
            </div>
          </div>
        </div>

        <!-- Row 4: Effective From & Time -->
        <div class="two-col-grid">
          <div class="form-group">
            <label class="field-label">Effective From</label>
            <div class="input-with-icon">
              <span class="material-symbols-outlined input-icon-left">calendar_today</span>
              <input
                type="date"
                class="icon-input"
                [ngModel]="effectiveFrom()"
                (ngModelChange)="effectiveFrom.set($event)"
              />
            </div>
          </div>

          <div class="form-group">
            <label class="field-label">Time</label>
            <div class="input-with-icon">
              <span class="material-symbols-outlined input-icon-left">schedule</span>
              <input
                type="time"
                class="icon-input"
                [ngModel]="effectiveTime()"
                (ngModelChange)="effectiveTime.set($event)"
              />
            </div>
          </div>
        </div>

        <!-- Row 5: Reason for Changes -->
        <div class="form-group">
          <label class="field-label">Reason for Changes</label>
          <div class="textarea-box">
            <textarea
              class="reason-textarea"
              maxlength="200"
              placeholder=""
              [ngModel]="reason()"
              (ngModelChange)="reason.set($event)"
            ></textarea>
            <span class="char-counter">{{ reason().length }} / 200</span>
          </div>
        </div>
      </div>

      <!-- Bottom Action Buttons -->
      <div class="footer-actions">
        <button class="btn-save" (click)="onSave()">Save Changes</button>
        <button class="btn-cancel" (click)="cancel.emit()">Cancel</button>
      </div>
    </div>
  `,
})
export class SetFairPriceCeilingComponent {
  @Output() cancel = new EventEmitter<void>();
  @Output() saved = new EventEmitter<{
    crop: string;
    grade: string;
    amount: number;
    frequency: 'Daily' | 'Weekly' | 'Monthly';
    effectiveFrom: string;
    time: string;
    reason: string;
  }>();

  readonly selectedCrop = signal<string>('Tomato');
  readonly selectedGrade = signal<string>('Grade 1 (G1)');
  readonly ceilingAmount = signal<string>('150');
  readonly frequency = signal<'Daily' | 'Weekly' | 'Monthly'>('Daily');
  readonly effectiveFrom = signal<string>('2026-10-20');
  readonly effectiveTime = signal<string>('10:00');
  readonly reason = signal<string>('');

  toggleCropSelect(): void {
    const crops = ['Tomato', 'Carrot', 'Onion', 'Cabbage', 'Beans', 'Potato'];
    const curr = this.selectedCrop();
    const nextIdx = (crops.indexOf(curr) + 1) % crops.length;
    this.selectedCrop.set(crops[nextIdx]!);
  }

  onSave(): void {
    const amt = parseFloat(this.ceilingAmount()) || 150;
    this.saved.emit({
      crop: this.selectedCrop(),
      grade: this.selectedGrade(),
      amount: amt,
      frequency: this.frequency(),
      effectiveFrom: this.effectiveFrom(),
      time: this.effectiveTime(),
      reason: this.reason(),
    });
  }
}
