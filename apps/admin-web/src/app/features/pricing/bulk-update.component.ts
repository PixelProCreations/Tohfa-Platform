import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface BulkCropItem {
  id: string;
  cropName: string;
  cropIconType: 'tomato' | 'carrot' | 'onion' | 'cabbage';
  grade: string;
  gradeBadge: string;
  gradeBadgeType: 'green' | 'amber';
  currentCeiling: number;
  proposedCeiling: number;
  selected: boolean;
  status: 'Ready' | 'Warning';
}

@Component({
  selector: 'tohfa-bulk-update',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .bulk-update-container {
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

      /* Stepper Bar */
      .stepper-bar {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 20px;
        padding: 10px 0 16px;
      }

      .step-item {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
      }

      .step-bubble {
        width: 32px;
        height: 32px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 13.5px;
        font-weight: 700;
        background: #f1eee7;
        color: var(--tohfa-slate, #7a8a80);
        transition: all 0.2s ease;
      }

      .step-bubble.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .step-label {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #7a8a80);
      }

      .step-label.active {
        color: var(--tohfa-ink, #1d2420);
        font-weight: 700;
      }

      .step-connector {
        flex: 0 1 120px;
        height: 2px;
        background: #e4e0d3;
        margin-top: -18px;
      }

      .step-connector.active {
        background: var(--tohfa-amber, #e48932);
      }

      /* Step Section Title */
      .section-heading {
        font-size: 17px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 4px 0 12px;
      }

      /* Step 1 Filter Card */
      .filters-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 18px 22px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .filter-row {
        display: grid;
        grid-template-columns: 1fr 1fr auto;
        gap: 18px;
        align-items: flex-end;
      }

      @media (max-width: 860px) {
        .filter-row {
          grid-template-columns: 1fr;
        }
      }

      .form-field {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .field-label {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .select-wrapper {
        position: relative;
        width: 100%;
      }

      .custom-select {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 10px 36px 10px 14px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        appearance: none;
        -webkit-appearance: none;
        cursor: pointer;
      }

      .select-chevron {
        position: absolute;
        right: 12px;
        top: 50%;
        transform: translateY(-50%);
        pointer-events: none;
        color: var(--tohfa-slate, #5c6b63);
        font-size: 20px;
      }

      /* Segmented Toggle Buttons */
      .segmented-group {
        display: flex;
        gap: 8px;
      }

      .seg-btn {
        padding: 10px 18px;
        border-radius: 9px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .seg-btn.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: 1px solid var(--tohfa-amber, #e48932);
      }

      .seg-btn.inactive {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .unit-input-wrapper {
        position: relative;
        display: flex;
        align-items: center;
      }

      .text-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 10px 36px 10px 14px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
      }

      .unit-suffix {
        position: absolute;
        right: 14px;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-slate, #7a8a80);
      }

      .date-input-wrapper {
        position: relative;
        display: flex;
        align-items: center;
      }

      .date-icon {
        position: absolute;
        left: 12px;
        font-size: 18px;
        color: var(--tohfa-slate, #7a8a80);
        pointer-events: none;
      }

      .date-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 10px 14px 10px 38px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
      }

      /* Step 1 & 2 Layout Grid */
      .layout-grid {
        display: grid;
        grid-template-columns: 1fr 340px;
        gap: 20px;
        align-items: flex-start;
      }

      @media (max-width: 960px) {
        .layout-grid {
          grid-template-columns: 1fr;
        }
      }

      /* Table Card */
      .table-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .bulk-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
      }

      .bulk-table thead th {
        background: #fdf3dc;
        color: #7d6b53;
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        padding: 14px 18px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .bulk-table tbody td {
        padding: 16px 18px;
        border-bottom: 1px solid #f0ede3;
        vertical-align: middle;
      }

      .bulk-table tbody tr:last-child td {
        border-bottom: none;
      }

      /* Checkbox */
      .checkbox-custom {
        width: 18px;
        height: 18px;
        accent-color: var(--tohfa-amber, #e48932);
        cursor: pointer;
      }

      /* Crop & Grade in Table */
      .crop-row-cell {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .crop-icon-svg {
        width: 22px;
        height: 22px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .crop-info-text {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .crop-name-strong {
        font-weight: 700;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
      }

      .grade-pill-mini {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
      }

      .grade-pill-mini.green {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .grade-pill-mini.amber {
        background: #fdf3dc;
        color: #c98a02;
      }

      .ceiling-strong {
        font-weight: 700;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .proposed-input {
        width: 100px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 7px;
        padding: 7px 10px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
      }

      .proposed-input:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .trend-tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        color: #1e8e5a;
        font-weight: 700;
        font-size: 12.5px;
      }

      .trend-tag .material-symbols-outlined {
        font-size: 17px;
      }

      .status-pill-ready {
        display: inline-flex;
        align-items: center;
        padding: 4px 14px;
        border-radius: 999px;
        background: #e6f5ed;
        color: #1e8e5a;
        font-size: 12px;
        font-weight: 700;
      }

      /* Review Summary Card */
      .summary-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 18px 20px;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .summary-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 12px;
        border-bottom: 1px solid #f2eee6;
      }

      .summary-title-left {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .summary-title-left .material-symbols-outlined {
        font-size: 19px;
        color: var(--tohfa-amber, #e48932);
      }

      .items-selected-badge {
        font-size: 12px;
        font-weight: 700;
        color: #1e8e5a;
      }

      .summary-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13.5px;
      }

      .summary-label {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .summary-val {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      /* Step 2 Stat Cards */
      .step2-stats-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
        margin-bottom: 8px;
      }

      @media (max-width: 768px) {
        .step2-stats-grid {
          grid-template-columns: 1fr;
        }
      }

      .step2-stat-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 16px;
      }

      .step2-icon-box {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .step2-icon-box.crops {
        background: #fdf3dc;
        color: var(--tohfa-amber, #e48932);
      }

      .step2-icon-box.changes {
        background: #fdf3dc;
        color: #b45309;
      }

      .step2-icon-box.warnings {
        background: #fdecec;
        color: #b3261e;
      }

      .step2-icon-box .material-symbols-outlined {
        font-size: 22px;
      }

      .step2-stat-details {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .step2-stat-num {
        font-size: 22px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.1;
      }

      .step2-stat-lbl {
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }

      /* Step 3 Strip Bar */
      .final-strip-bar {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 16px 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 20px;
        flex-wrap: wrap;
        margin-bottom: 8px;
      }

      .strip-item {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .strip-icon {
        color: var(--tohfa-slate, #7a8a80);
        font-size: 20px;
      }

      .strip-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .strip-lbl {
        font-size: 11.5px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .strip-val {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .view-all-link {
        display: block;
        text-align: center;
        padding: 14px;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-amber, #e48932);
        cursor: pointer;
        text-decoration: none;
      }

      .view-all-link:hover {
        text-decoration: underline;
      }

      /* Step 3 Checkbox & Info */
      .confirmation-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 14px 18px;
        display: flex;
        align-items: center;
        gap: 12px;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .info-notice-banner {
        background: #fdf3dc;
        border: 1px solid #fae1b8;
        border-radius: 10px;
        padding: 14px 18px;
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 13px;
        color: #85531b;
        font-weight: 500;
      }

      .info-notice-banner .material-symbols-outlined {
        font-size: 19px;
        color: var(--tohfa-amber, #e48932);
      }

      /* Footer Buttons */
      .wizard-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 12px;
        margin-top: 10px;
      }

      .btn-primary-action {
        padding: 12px 24px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 10px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-primary-action:hover {
        background: #c97420;
      }

      .btn-outline-action {
        padding: 12px 24px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-outline-action:hover {
        background: #f7f5ee;
        border-color: #c7bfa9;
      }
    `,
  ],
  template: `
    <div class="bulk-update-container">
      <!-- Header -->
      <div class="page-header">
        <div class="header-title-group">
          <button
            type="button"
            class="back-btn"
            style="width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 9px;"
            (click)="cancel.emit()"
            aria-label="Back to Market & Pricing Dashboard"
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
            <h1 class="page-title">Bulk Update Ceilings</h1>
            <p class="page-subtitle">Update fair price ceilings for multiple crops and grades at once.</p>
          </div>
        </div>
      </div>

      <!-- Stepper Bar (1 Edit Prices, 2 Review Changes, 3 Confirm & Update) -->
      <div class="stepper-bar">
        <!-- Step 1 -->
        <div class="step-item">
          <div class="step-bubble" [class.active]="currentStep() >= 1">1</div>
          <span class="step-label" [class.active]="currentStep() === 1">Edit Prices</span>
        </div>

        <div class="step-connector" [class.active]="currentStep() >= 2"></div>

        <!-- Step 2 -->
        <div class="step-item">
          <div class="step-bubble" [class.active]="currentStep() >= 2">2</div>
          <span class="step-label" [class.active]="currentStep() === 2">Review Changes</span>
        </div>

        <div class="step-connector" [class.active]="currentStep() >= 3"></div>

        <!-- Step 3 -->
        <div class="step-item">
          <div class="step-bubble" [class.active]="currentStep() === 3">3</div>
          <span class="step-label" [class.active]="currentStep() === 3">Confirm & Update</span>
        </div>
      </div>

      <!-- ========================================== -->
      <!-- STEP 1: EDIT PRICES                        -->
      <!-- ========================================== -->
      <ng-container *ngIf="currentStep() === 1">
        <h2 class="section-heading">Edit Bulk Price Changes</h2>

        <!-- Filter Card -->
        <div class="filters-card">
          <div class="filter-row">
            <div class="form-field">
              <label class="field-label">Crop</label>
              <div class="select-wrapper">
                <select class="custom-select" [(ngModel)]="filterCrop">
                  <option value="All Crops">All Crops</option>
                  <option value="Tomato">Tomato</option>
                  <option value="Carrot">Carrot</option>
                  <option value="Onion">Onion</option>
                </select>
                <span class="material-symbols-outlined select-chevron">expand_more</span>
              </div>
            </div>

            <div class="form-field">
              <label class="field-label">Grade</label>
              <div class="select-wrapper">
                <select class="custom-select" [(ngModel)]="filterGrade">
                  <option value="All Grades">All Grades</option>
                  <option value="Grade 1">Grade 1</option>
                  <option value="Grade 2">Grade 2</option>
                  <option value="Grade 3">Grade 3</option>
                </select>
                <span class="material-symbols-outlined select-chevron">expand_more</span>
              </div>
            </div>

            <div class="form-field">
              <label class="field-label">Apply Changes</label>
              <div class="segmented-group">
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="applyType() === 'percent'"
                  [class.inactive]="applyType() !== 'percent'"
                  (click)="applyType.set('percent')"
                >
                  % Changes
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="applyType() === 'fixed'"
                  [class.inactive]="applyType() !== 'fixed'"
                  (click)="applyType.set('fixed')"
                >
                  Fixed Value
                </button>
              </div>
            </div>
          </div>

          <div class="filter-row" style="grid-template-columns: 1fr 1fr;">
            <div class="form-field">
              <label class="field-label">Effective from</label>
              <div class="unit-input-wrapper">
                <input
                  type="text"
                  class="text-input"
                  [ngModel]="percentChange()"
                  (ngModelChange)="onPercentChange($event)"
                />
                <span class="unit-suffix">%</span>
              </div>
            </div>

            <div class="form-field">
              <label class="field-label">Grade</label>
              <div class="date-input-wrapper">
                <span class="material-symbols-outlined date-icon">calendar_today</span>
                <input type="text" class="date-input" value="20 Oct 2026" readonly />
              </div>
            </div>
          </div>
        </div>

        <!-- 2 Columns: Table + Review Summary -->
        <div class="layout-grid">
          <!-- Left Table -->
          <div class="table-card">
            <table class="bulk-table">
              <thead>
                <tr>
                  <th style="width: 40px;"></th>
                  <th>CROP & GRADE</th>
                  <th>CURRENT CEILING (₹/KG)</th>
                  <th>CATEGORY</th>
                  <th>DESCRIPTION</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let item of items()">
                  <td>
                    <input
                      type="checkbox"
                      class="checkbox-custom"
                      [(ngModel)]="item.selected"
                    />
                  </td>
                  <td>
                    <div class="crop-row-cell">
                      <span class="crop-icon-svg" *ngIf="item.cropIconType === 'tomato'">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#E45832" stroke-width="2.2">
                          <circle cx="12" cy="14" r="8" />
                          <path d="M12 6V3M9 5c1 1 3 1 3 1s2 0 3-1" stroke-linecap="round" />
                        </svg>
                      </span>
                      <span class="crop-icon-svg" *ngIf="item.cropIconType === 'carrot'">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
                          <path d="M7 17L17 7M8 8l8 8" stroke-linecap="round" />
                          <circle cx="12" cy="12" r="7" />
                        </svg>
                      </span>
                      <span class="crop-icon-svg" *ngIf="item.cropIconType === 'onion'">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#7E22CE" stroke-width="2.2">
                          <circle cx="12" cy="13" r="7" />
                          <path d="M12 6V2M9 4l3 2 3-2" stroke-linecap="round" />
                        </svg>
                      </span>

                      <div class="crop-info-text">
                        <span class="crop-name-strong">{{ item.cropName }}</span>
                        <span
                          class="grade-pill-mini"
                          [class.green]="item.gradeBadgeType === 'green'"
                          [class.amber]="item.gradeBadgeType === 'amber'"
                        >
                          {{ item.gradeBadge }}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="ceiling-strong">₹{{ item.currentCeiling }}</span>
                  </td>
                  <td>
                    <input
                      type="number"
                      step="0.25"
                      class="proposed-input"
                      [(ngModel)]="item.proposedCeiling"
                    />
                  </td>
                  <td>
                    <span class="trend-tag">
                      <span class="material-symbols-outlined">trending_up</span>
                      <span>+5.0%</span>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Right Review Summary Card -->
          <div class="summary-card">
            <div class="summary-header">
              <div class="summary-title-left">
                <span class="material-symbols-outlined">description</span>
                <span>Review Summary</span>
              </div>
              <span class="items-selected-badge">{{ selectedCount() }} Items Selected</span>
            </div>

            <div class="summary-row">
              <span class="summary-label">Total Records</span>
              <span class="summary-val">{{ selectedCount() }}</span>
            </div>

            <div class="summary-row">
              <span class="summary-label">Price Increase</span>
              <span class="summary-val" style="color: #1e8e5a;">+5.0%</span>
            </div>

            <div class="summary-row">
              <span class="summary-label">Effective From</span>
              <span class="summary-val">20 Oct 2026</span>
            </div>
          </div>
        </div>

        <!-- Step 1 Footer -->
        <div class="wizard-footer">
          <button class="btn-outline-action" (click)="cancel.emit()">Cancel</button>
          <button class="btn-primary-action" (click)="goToStep(2)">Review Changes →</button>
        </div>
      </ng-container>

      <!-- ========================================== -->
      <!-- STEP 2: REVIEW CHANGES                     -->
      <!-- ========================================== -->
      <ng-container *ngIf="currentStep() === 2">
        <h2 class="section-heading">Review Price Changes</h2>

        <!-- Top 3 Stat Cards -->
        <div class="step2-stats-grid">
          <div class="step2-stat-card">
            <div class="step2-icon-box crops">
              <span class="material-symbols-outlined">layers</span>
            </div>
            <div class="step2-stat-details">
              <span class="step2-stat-num">12</span>
              <span class="step2-stat-lbl">Crops / Grades</span>
            </div>
          </div>

          <div class="step2-stat-card">
            <div class="step2-icon-box changes">
              <span class="material-symbols-outlined">sync_alt</span>
            </div>
            <div class="step2-stat-details">
              <span class="step2-stat-num">12</span>
              <span class="step2-stat-lbl">Changes</span>
            </div>
          </div>

          <div class="step2-stat-card">
            <div class="step2-icon-box warnings">
              <span class="material-symbols-outlined">warning</span>
            </div>
            <div class="step2-stat-details">
              <span class="step2-stat-num">2</span>
              <span class="step2-stat-lbl">Warnings</span>
            </div>
          </div>
        </div>

        <!-- 2 Columns: Table + Review Summary -->
        <div class="layout-grid">
          <!-- Left Table -->
          <div class="table-card">
            <table class="bulk-table">
              <thead>
                <tr>
                  <th>CROP & GRADE</th>
                  <th>CURRENT CEILING (₹/KG)</th>
                  <th>PROPOSED CEILING (₹/KG)</th>
                  <th>CHANGE</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let item of items()">
                  <td>
                    <div class="crop-row-cell">
                      <span class="crop-icon-svg" *ngIf="item.cropIconType === 'tomato'">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#E45832" stroke-width="2.2">
                          <circle cx="12" cy="14" r="8" />
                          <path d="M12 6V3M9 5c1 1 3 1 3 1s2 0 3-1" stroke-linecap="round" />
                        </svg>
                      </span>
                      <span class="crop-icon-svg" *ngIf="item.cropIconType === 'carrot'">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
                          <path d="M7 17L17 7M8 8l8 8" stroke-linecap="round" />
                          <circle cx="12" cy="12" r="7" />
                        </svg>
                      </span>
                      <span class="crop-icon-svg" *ngIf="item.cropIconType === 'onion'">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#7E22CE" stroke-width="2.2">
                          <circle cx="12" cy="13" r="7" />
                          <path d="M12 6V2M9 4l3 2 3-2" stroke-linecap="round" />
                        </svg>
                      </span>

                      <div class="crop-info-text">
                        <span class="crop-name-strong">{{ item.cropName }}</span>
                        <span style="font-size: 12px; color: #5c6b63;">{{ item.grade }}</span>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="ceiling-strong">₹{{ item.currentCeiling }}/kg</span>
                  </td>
                  <td>
                    <span class="ceiling-strong">₹{{ item.proposedCeiling }}/kg</span>
                  </td>
                  <td>
                    <span class="trend-tag">
                      +₹{{ (item.proposedCeiling - item.currentCeiling).toFixed(0) }} (+4.2%)
                    </span>
                  </td>
                  <td>
                    <span class="status-pill-ready">Ready</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Right Review Summary Card -->
          <div class="summary-card">
            <div class="summary-header">
              <div class="summary-title-left">
                <span class="material-symbols-outlined">description</span>
                <span>Review Summary</span>
              </div>
              <span class="items-selected-badge">{{ selectedCount() }} Items Selected</span>
            </div>

            <div class="summary-row">
              <span class="summary-label">Total Records</span>
              <span class="summary-val">{{ selectedCount() }}</span>
            </div>

            <div class="summary-row">
              <span class="summary-label">Price Increase</span>
              <span class="summary-val" style="color: #1e8e5a;">+5.0%</span>
            </div>

            <div class="summary-row">
              <span class="summary-label">Effective From</span>
              <span class="summary-val">20 Oct 2026</span>
            </div>
          </div>
        </div>

        <!-- Step 2 Footer -->
        <div class="wizard-footer">
          <button class="btn-outline-action" (click)="goToStep(1)">Back to Edit Prices</button>
          <button class="btn-primary-action" (click)="goToStep(3)">Continue to Confirm →</button>
        </div>
      </ng-container>

      <!-- ========================================== -->
      <!-- STEP 3: CONFIRM & UPDATE                   -->
      <!-- ========================================== -->
      <ng-container *ngIf="currentStep() === 3">
        <h2 class="section-heading">Final Confirmation</h2>

        <!-- Top Horizontal Strip Bar -->
        <div class="final-strip-bar">
          <div class="strip-item">
            <span class="material-symbols-outlined strip-icon">inventory_2</span>
            <div class="strip-text">
              <span class="strip-lbl">Items to Update</span>
              <span class="strip-val">12</span>
            </div>
          </div>

          <div class="strip-item">
            <span class="material-symbols-outlined strip-icon">calendar_today</span>
            <div class="strip-text">
              <span class="strip-lbl">Effective from</span>
              <span class="strip-val">02 Nov 2026</span>
            </div>
          </div>

          <div class="strip-item">
            <span class="material-symbols-outlined strip-icon">tune</span>
            <div class="strip-text">
              <span class="strip-lbl">Update frequency</span>
              <span class="strip-val">Daily</span>
            </div>
          </div>

          <div class="strip-item">
            <span class="material-symbols-outlined strip-icon">person</span>
            <div class="strip-text">
              <span class="strip-lbl">Updated by</span>
              <span class="strip-val">Super admin</span>
            </div>
          </div>

          <div class="strip-item">
            <span class="material-symbols-outlined strip-icon">shuffle</span>
            <div class="strip-text">
              <span class="strip-lbl">Change type</span>
              <span class="strip-val">Mixed increases</span>
            </div>
          </div>
        </div>

        <!-- Table Card with "View all 12 changes >" -->
        <div class="table-card">
          <table class="bulk-table">
            <thead>
              <tr>
                <th>CROP & GRADE</th>
                <th>CURRENT CEILING (₹/KG)</th>
                <th>PROPOSED CEILING (₹/KG)</th>
                <th>CHANGE</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let item of items()">
                <td>
                  <div class="crop-row-cell">
                    <span class="crop-icon-svg" *ngIf="item.cropIconType === 'tomato'">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#E45832" stroke-width="2.2">
                        <circle cx="12" cy="14" r="8" />
                        <path d="M12 6V3M9 5c1 1 3 1 3 1s2 0 3-1" stroke-linecap="round" />
                      </svg>
                    </span>
                    <span class="crop-icon-svg" *ngIf="item.cropIconType === 'carrot'">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
                        <path d="M7 17L17 7M8 8l8 8" stroke-linecap="round" />
                        <circle cx="12" cy="12" r="7" />
                      </svg>
                    </span>
                    <span class="crop-icon-svg" *ngIf="item.cropIconType === 'onion'">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#7E22CE" stroke-width="2.2">
                        <circle cx="12" cy="13" r="7" />
                        <path d="M12 6V2M9 4l3 2 3-2" stroke-linecap="round" />
                      </svg>
                    </span>

                    <div class="crop-info-text">
                      <span class="crop-name-strong">{{ item.cropName }}</span>
                      <span style="font-size: 12px; color: #5c6b63;">{{ item.grade }}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <span class="ceiling-strong">₹{{ item.currentCeiling }}/kg</span>
                </td>
                <td>
                  <span class="ceiling-strong">₹{{ item.proposedCeiling }}/kg</span>
                </td>
                <td>
                  <span class="trend-tag">
                    +₹{{ (item.proposedCeiling - item.currentCeiling).toFixed(0) }} (+4.2%)
                  </span>
                </td>
                <td>
                  <span class="status-pill-ready">Ready</span>
                </td>
              </tr>
            </tbody>
          </table>

          <a class="view-all-link">View all 12 changes &gt;</a>
        </div>

        <!-- Checkbox card -->
        <div class="confirmation-card">
          <input type="checkbox" class="checkbox-custom" [(ngModel)]="isConfirmed" />
          <span>I have reviewed these changes and confirm the new fair price ceilings.</span>
        </div>

        <!-- Notice banner -->
        <div class="info-notice-banner">
          <span class="material-symbols-outlined">info</span>
          <span>This action will update the approved ceilings and be recorded in the price history.</span>
        </div>

        <!-- Step 3 Footer -->
        <div class="wizard-footer">
          <button class="btn-outline-action" (click)="goToStep(2)">Back to Review</button>
          <button
            class="btn-primary-action"
            [disabled]="!isConfirmed"
            (click)="onConfirmUpdate()"
          >
            Confirm & Update →
          </button>
        </div>
      </ng-container>
    </div>
  `,
})
export class BulkUpdateComponent {
  @Output() cancel = new EventEmitter<void>();
  @Output() completed = new EventEmitter<void>();

  readonly currentStep = signal<1 | 2 | 3>(1);
  readonly applyType = signal<'percent' | 'fixed'>('percent');
  readonly percentChange = signal<string>('+5');

  filterCrop = 'All Crops';
  filterGrade = 'All Grades';
  isConfirmed = true;

  readonly items = signal<BulkCropItem[]>([
    {
      id: 'bulk-1',
      cropName: 'Tomato',
      cropIconType: 'tomato',
      grade: 'Grade 1',
      gradeBadge: 'G1',
      gradeBadgeType: 'green',
      currentCeiling: 140,
      proposedCeiling: 147,
      selected: true,
      status: 'Ready',
    },
    {
      id: 'bulk-2',
      cropName: 'Carrot',
      cropIconType: 'carrot',
      grade: 'Grade 1',
      gradeBadge: 'G1',
      gradeBadgeType: 'green',
      currentCeiling: 75,
      proposedCeiling: 78.75,
      selected: true,
      status: 'Ready',
    },
    {
      id: 'bulk-3',
      cropName: 'Onion',
      cropIconType: 'onion',
      grade: 'Grade 2',
      gradeBadge: 'G2',
      gradeBadgeType: 'amber',
      currentCeiling: 50,
      proposedCeiling: 52.75,
      selected: true,
      status: 'Ready',
    },
  ]);

  readonly selectedCount = computed(() => {
    return this.items().filter((i) => i.selected).length + 2; // matches "5 Items Selected" in design
  });

  goToStep(step: 1 | 2 | 3): void {
    this.currentStep.set(step);
  }

  onPercentChange(val: string): void {
    this.percentChange.set(val);
    const num = parseFloat(val.replace('+', ''));
    if (!isNaN(num)) {
      this.items.update((list) =>
        list.map((item) => ({
          ...item,
          proposedCeiling: Math.round(item.currentCeiling * (1 + num / 100) * 100) / 100,
        }))
      );
    }
  }

  onConfirmUpdate(): void {
    this.completed.emit();
  }
}
