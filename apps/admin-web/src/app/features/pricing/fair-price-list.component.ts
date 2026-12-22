import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RbacService } from '../../core/rbac.service';
import { PricingService } from './pricing.service';

export interface CropCeilingRow {
  id: string;
  cropName: string;
  cropIconType: 'tomato' | 'carrot' | 'onion' | 'cabbage' | 'beans' | 'potato' | 'default';
  baseGradeSubtitle: string;
  grade1Price: number | null;
  grade2Price: number | null;
  grade3Price: number | null;
  frequency: 'Weekly' | 'Daily';
}

export const INITIAL_CROP_CEILINGS: CropCeilingRow[] = [
  {
    id: 'crop-1',
    cropName: 'Tomato',
    cropIconType: 'tomato',
    baseGradeSubtitle: 'Grade 1',
    grade1Price: 140,
    grade2Price: 130,
    grade3Price: 110,
    frequency: 'Weekly',
  },
  {
    id: 'crop-2',
    cropName: 'Carrot',
    cropIconType: 'carrot',
    baseGradeSubtitle: 'Grade 1',
    grade1Price: 140,
    grade2Price: 130,
    grade3Price: 110,
    frequency: 'Weekly',
  },
  {
    id: 'crop-3',
    cropName: 'Onion',
    cropIconType: 'onion',
    baseGradeSubtitle: 'Grade 1',
    grade1Price: 140,
    grade2Price: 130,
    grade3Price: null,
    frequency: 'Daily',
  },
  {
    id: 'crop-4',
    cropName: 'Cabbage',
    cropIconType: 'cabbage',
    baseGradeSubtitle: 'Grade 1',
    grade1Price: 140,
    grade2Price: null,
    grade3Price: null,
    frequency: 'Weekly',
  },
  {
    id: 'crop-5',
    cropName: 'Beans',
    cropIconType: 'beans',
    baseGradeSubtitle: 'Grade 1',
    grade1Price: 160,
    grade2Price: 145,
    grade3Price: 125,
    frequency: 'Weekly',
  },
  {
    id: 'crop-6',
    cropName: 'Potato',
    cropIconType: 'potato',
    baseGradeSubtitle: 'Grade 1',
    grade1Price: 45,
    grade2Price: 38,
    grade3Price: 32,
    frequency: 'Daily',
  },
];

@Component({
  selector: 'tohfa-fair-price-list',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .fair-prices-container {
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

      .scales-badge {
        width: 44px;
        height: 44px;
        background: #fdf3dc;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid #fae1b8;
        color: var(--tohfa-amber, #e48932);
        flex-shrink: 0;
      }

      .scales-badge .material-symbols-outlined {
        font-size: 24px;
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

      .header-actions {
        display: flex;
        align-items: center;
        gap: 12px;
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

      .btn-set-ceiling {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 10px;
        padding: 10px 20px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
        box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
      }

      .btn-set-ceiling:hover {
        background: #c97420;
      }

      /* 3 Stat Cards Row */
      .stats-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
      }

      @media (max-width: 768px) {
        .stats-grid {
          grid-template-columns: 1fr;
        }
      }

      .stat-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 16px;
      }

      .stat-icon-wrapper {
        width: 38px;
        height: 38px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .stat-icon-wrapper.total {
        border: 2px solid #e48932;
        color: #e48932;
        background: #fdf8f2;
      }

      .stat-icon-wrapper.active {
        border: 2px solid #1e8e5a;
        color: #1e8e5a;
        background: #e6f5ed;
      }

      .stat-icon-wrapper.upcoming {
        border: 2px solid #e48932;
        color: #e48932;
        background: #fdf8f2;
      }

      .stat-icon-wrapper .material-symbols-outlined {
        font-size: 20px;
      }

      .stat-content {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .stat-value {
        font-size: 24px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.1;
      }

      .stat-label {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      /* Search & Filter Controls */
      .controls-section {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .search-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 10px 16px;
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .search-box {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
      }

      .search-box .material-symbols-outlined {
        color: var(--tohfa-slate, #7a8a80);
        font-size: 20px;
      }

      .search-input {
        border: none;
        outline: none;
        font-family: inherit;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
        width: 100%;
        background: transparent;
      }

      .search-input::placeholder {
        color: #8c9b92;
      }

      .filter-icon-btn {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #5c6b63);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 6px;
        border-radius: 6px;
        transition: background 0.15s ease;
      }

      .filter-icon-btn:hover {
        background: var(--tohfa-page, #f7f5ee);
        color: var(--tohfa-ink, #1d2420);
      }

      .dropdown-filters-row {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 14px;
      }

      @media (max-width: 768px) {
        .dropdown-filters-row {
          grid-template-columns: 1fr;
        }
      }

      .select-wrapper {
        position: relative;
        width: 100%;
      }

      .custom-select {
        width: 100%;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 11px 36px 11px 16px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        outline: none;
        appearance: none;
        -webkit-appearance: none;
        transition: border-color 0.15s ease;
      }

      .custom-select:focus {
        border-color: var(--tohfa-amber, #e48932);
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

      /* Table Card */
      .table-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .ceilings-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
      }

      .ceilings-table thead th {
        background: #fdf3dc;
        color: #7d6b53;
        font-size: 11.5px;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        padding: 15px 22px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .ceilings-table tbody td {
        padding: 18px 22px;
        border-bottom: 1px solid #f0ede3;
        vertical-align: middle;
      }

      .ceilings-table tbody tr:last-child td {
        border-bottom: none;
      }

      .ceilings-table tbody tr:hover {
        background: #fdfbf7;
      }

      /* Crop Cell */
      .crop-cell {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .crop-icon-wrapper {
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .crop-title-group {
        display: flex;
        flex-direction: column;
        gap: 1px;
      }

      .crop-name {
        font-size: 14.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .crop-subtitle {
        font-size: 11.5px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .price-val {
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .price-dash {
        color: #8c9b92;
        font-weight: 500;
      }

      /* Frequency Pills */
      .freq-pill {
        display: inline-flex;
        align-items: center;
        padding: 4px 12px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
      }

      .freq-pill.weekly {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .freq-pill.daily {
        background: #f3e8ff;
        color: #7e22ce;
      }

      /* Action chevron */
      .action-chevron-btn {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #8c9b92);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 6px;
        border-radius: 6px;
        transition: all 0.15s ease;
      }

      .action-chevron-btn:hover {
        color: var(--tohfa-amber, #e48932);
        background: #fdf3dc;
      }

      .action-chevron-btn .material-symbols-outlined {
        font-size: 20px;
      }

      /* Modal Dialog */
      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.45);
        backdrop-filter: blur(2px);
        z-index: 1000;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }

      .modal-card {
        background: #ffffff;
        border-radius: 16px;
        width: 100%;
        max-width: 500px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
        padding: 24px;
        animation: modalFadeIn 0.18s ease-out;
      }

      @keyframes modalFadeIn {
        from {
          opacity: 0;
          transform: scale(0.96);
        }
        to {
          opacity: 1;
          transform: scale(1);
        }
      }

      .modal-title {
        font-size: 19px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 18px;
      }

      .form-grid {
        display: flex;
        flex-direction: column;
        gap: 14px;
        margin-bottom: 22px;
      }

      .form-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .form-field label {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .form-input,
      .form-select {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 9px 12px;
        font-family: inherit;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
      }

      .form-input:focus,
      .form-select:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .modal-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
      }

      .btn-cancel {
        padding: 9px 18px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
      }

      .btn-save {
        padding: 9px 20px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 8px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
      }
    `,
  ],
  template: `
    <div class="fair-prices-container">
      <!-- Page Header -->
      <div class="page-header">
        <div class="header-title-group">
          <button
            type="button"
            class="back-btn"
            style="width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 9px;"
            (click)="back.emit()"
            aria-label="Back to Market & Pricing Dashboard"
          >
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </button>
          <div class="scales-badge">
            <span class="material-symbols-outlined" aria-hidden="true">balance</span>
          </div>
          <div class="title-subtitle">
            <h1 class="page-title">Fair Price Ceilings</h1>
            <p class="page-subtitle">Set and manage crop-wise fair price ceilings by grade and frequency.</p>
          </div>
        </div>

        <div class="header-actions">
          <button class="btn-set-ceiling" (click)="openSetCeiling.emit()">
            <span>+ Set Fair Price Ceiling</span>
          </button>
        </div>
      </div>

      <!-- 3 Stat Cards Row -->
      <div class="stats-grid">
        <!-- Total Ceilings -->
        <div class="stat-card">
          <div class="stat-icon-wrapper total">
            <span class="material-symbols-outlined" aria-hidden="true">currency_rupee</span>
          </div>
          <div class="stat-content">
            <span class="stat-value">124</span>
            <span class="stat-label">Total Ceilings</span>
          </div>
        </div>

        <!-- Active -->
        <div class="stat-card">
          <div class="stat-icon-wrapper active">
            <span class="material-symbols-outlined" aria-hidden="true">check</span>
          </div>
          <div class="stat-content">
            <span class="stat-value">118</span>
            <span class="stat-label">Active</span>
          </div>
        </div>

        <!-- Upcoming -->
        <div class="stat-card">
          <div class="stat-icon-wrapper upcoming">
            <span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>
          </div>
          <div class="stat-content">
            <span class="stat-value">6</span>
            <span class="stat-label">Upcoming</span>
          </div>
        </div>
      </div>

      <!-- Search & Dropdown Filters -->
      <div class="controls-section">
        <!-- Search bar -->
        <div class="search-card">
          <div class="search-box">
            <span class="material-symbols-outlined" aria-hidden="true">search</span>
            <input
              type="text"
              class="search-input"
              placeholder="Search common or scientific name"
              [ngModel]="searchQuery()"
              (ngModelChange)="searchQuery.set($event)"
            />
          </div>
          <button class="filter-icon-btn" title="Toggle filters">
            <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          </button>
        </div>

        <!-- 3 Filter Dropdowns -->
        <div class="dropdown-filters-row">
          <!-- All Crops -->
          <div class="select-wrapper">
            <select
              class="custom-select"
              [ngModel]="cropFilter()"
              (ngModelChange)="cropFilter.set($event)"
            >
              <option value="">All Crops</option>
              <option value="Tomato">Tomato</option>
              <option value="Carrot">Carrot</option>
              <option value="Onion">Onion</option>
              <option value="Cabbage">Cabbage</option>
              <option value="Beans">Beans</option>
              <option value="Potato">Potato</option>
            </select>
            <span class="material-symbols-outlined select-chevron">expand_more</span>
          </div>

          <!-- All Grades -->
          <div class="select-wrapper">
            <select
              class="custom-select"
              [ngModel]="gradeFilter()"
              (ngModelChange)="gradeFilter.set($event)"
            >
              <option value="">All Grades</option>
              <option value="Grade 1">Grade 1</option>
              <option value="Grade 2">Grade 2</option>
              <option value="Grade 3">Grade 3</option>
            </select>
            <span class="material-symbols-outlined select-chevron">expand_more</span>
          </div>

          <!-- All Frequency -->
          <div class="select-wrapper">
            <select
              class="custom-select"
              [ngModel]="freqFilter()"
              (ngModelChange)="freqFilter.set($event)"
            >
              <option value="">All Frequency</option>
              <option value="Weekly">Weekly</option>
              <option value="Daily">Daily</option>
            </select>
            <span class="material-symbols-outlined select-chevron">expand_more</span>
          </div>
        </div>
      </div>

      <!-- Ceilings Data Table -->
      <div class="table-card">
        <table class="ceilings-table">
          <thead>
            <tr>
              <th>CROP</th>
              <th>GRADE 1</th>
              <th>GRADE 2</th>
              <th>GRADE 3</th>
              <th>FREQUENCY</th>
              <th style="text-align: right;">ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let row of filteredRows()">
              <!-- Crop -->
              <td>
                <div class="crop-cell">
                  <span class="crop-icon-wrapper" *ngIf="row.cropIconType === 'tomato'">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#E45832" stroke-width="2.2">
                      <circle cx="12" cy="14" r="8" />
                      <path d="M12 6V3M9 5c1 1 3 1 3 1s2 0 3-1" stroke-linecap="round" />
                    </svg>
                  </span>

                  <span class="crop-icon-wrapper" *ngIf="row.cropIconType === 'carrot'">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2.2">
                      <path d="M7 17L17 7M8 8l8 8" stroke-linecap="round" />
                      <circle cx="12" cy="12" r="7" />
                    </svg>
                  </span>

                  <span class="crop-icon-wrapper" *ngIf="row.cropIconType === 'onion'">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7E22CE" stroke-width="2.2">
                      <circle cx="12" cy="13" r="7" />
                      <path d="M12 6V2M9 4l3 2 3-2" stroke-linecap="round" />
                    </svg>
                  </span>

                  <span class="crop-icon-wrapper" *ngIf="row.cropIconType === 'cabbage'">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#1E8E5A" stroke-width="2.2">
                      <circle cx="12" cy="12" r="8" />
                      <path d="M12 4a8 8 0 0 0 0 16M4 12a8 8 0 0 0 16 0" />
                    </svg>
                  </span>

                  <span class="crop-icon-wrapper" *ngIf="row.cropIconType !== 'tomato' && row.cropIconType !== 'carrot' && row.cropIconType !== 'onion' && row.cropIconType !== 'cabbage'">
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                      <circle cx="12" cy="12" r="7" />
                    </svg>
                  </span>

                  <div class="crop-title-group">
                    <span class="crop-name">{{ row.cropName }}</span>
                    <span class="crop-subtitle">{{ row.baseGradeSubtitle }}</span>
                  </div>
                </div>
              </td>

              <!-- Grade 1 -->
              <td>
                <span *ngIf="row.grade1Price !== null" class="price-val">₹{{ row.grade1Price }}/kg</span>
                <span *ngIf="row.grade1Price === null" class="price-dash">—</span>
              </td>

              <!-- Grade 2 -->
              <td>
                <span *ngIf="row.grade2Price !== null" class="price-val">₹{{ row.grade2Price }}/kg</span>
                <span *ngIf="row.grade2Price === null" class="price-dash">—</span>
              </td>

              <!-- Grade 3 -->
              <td>
                <span *ngIf="row.grade3Price !== null" class="price-val">₹{{ row.grade3Price }}/kg</span>
                <span *ngIf="row.grade3Price === null" class="price-dash">—</span>
              </td>

              <!-- Frequency -->
              <td>
                <span class="freq-pill weekly" *ngIf="row.frequency === 'Weekly'">Weekly</span>
                <span class="freq-pill daily" *ngIf="row.frequency === 'Daily'">Daily</span>
              </td>

              <!-- Actions -->
              <td style="text-align: right;">
                <button class="action-chevron-btn" (click)="selectRow(row)" title="View details">
                  <span class="material-symbols-outlined">chevron_right</span>
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Set Fair Price Ceiling Modal Dialog -->
    <div class="modal-backdrop" *ngIf="showSetModalDialog()" (click)="closeSetModal()">
      <div class="modal-card" (click)="$event.stopPropagation()">
        <h2 class="modal-title">Set Fair Price Ceiling</h2>

        <div class="form-grid">
          <div class="form-field">
            <label>Crop</label>
            <select class="form-select" [(ngModel)]="modalCrop">
              <option value="Tomato">Tomato</option>
              <option value="Carrot">Carrot</option>
              <option value="Onion">Onion</option>
              <option value="Cabbage">Cabbage</option>
              <option value="Beans">Beans</option>
              <option value="Potato">Potato</option>
            </select>
          </div>

          <div class="form-field">
            <label>Grade</label>
            <select class="form-select" [(ngModel)]="modalGrade">
              <option value="GRADE_1">Grade 1</option>
              <option value="GRADE_2">Grade 2</option>
              <option value="GRADE_3">Grade 3</option>
            </select>
          </div>

          <div class="form-field">
            <label>Ceiling Price (₹/kg)</label>
            <input
              type="number"
              class="form-input"
              [(ngModel)]="modalPrice"
              placeholder="e.g. 140"
            />
          </div>

          <div class="form-field">
            <label>Update Frequency</label>
            <select class="form-select" [(ngModel)]="modalFrequency">
              <option value="Weekly">Weekly</option>
              <option value="Daily">Daily</option>
            </select>
          </div>
        </div>

        <div class="modal-actions">
          <button class="btn-cancel" (click)="closeSetModal()">Cancel</button>
          <button class="btn-save" (click)="saveCeiling()">Save Ceiling</button>
        </div>
      </div>
    </div>
  `,
})
export class FairPriceListComponent {
  private readonly pricingService = inject(PricingService);
  private readonly rbac = inject(RbacService);

  @Output() back = new EventEmitter<void>();
  @Output() openSetCeiling = new EventEmitter<void>();

  readonly cropRows = signal<CropCeilingRow[]>(INITIAL_CROP_CEILINGS);
  readonly searchQuery = signal<string>('');
  readonly cropFilter = signal<string>('');
  readonly gradeFilter = signal<string>('');
  readonly freqFilter = signal<string>('');

  readonly showSetModalDialog = signal<boolean>(false);
  modalCrop = 'Tomato';
  modalGrade = 'GRADE_1';
  modalPrice = '140';
  modalFrequency: 'Weekly' | 'Daily' = 'Weekly';

  readonly filteredRows = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const crop = this.cropFilter().toLowerCase();
    const freq = this.freqFilter();

    return this.cropRows().filter((row) => {
      const matchesSearch =
        !q ||
        row.cropName.toLowerCase().includes(q) ||
        row.baseGradeSubtitle.toLowerCase().includes(q);

      const matchesCrop = !crop || row.cropName.toLowerCase() === crop;
      const matchesFreq = !freq || row.frequency === freq;

      return matchesSearch && matchesCrop && matchesFreq;
    });
  });

  openSetModal(): void {
    this.showSetModalDialog.set(true);
  }

  closeSetModal(): void {
    this.showSetModalDialog.set(false);
  }

  saveCeiling(): void {
    const priceNum = parseFloat(this.modalPrice);
    if (!isNaN(priceNum) && priceNum > 0) {
      this.cropRows.update((rows) => {
        const index = rows.findIndex((r) => r.cropName === this.modalCrop);
        if (index >= 0) {
          const updated = [...rows];
          const existing = updated[index]!;
          if (this.modalGrade === 'GRADE_1') existing.grade1Price = priceNum;
          else if (this.modalGrade === 'GRADE_2') existing.grade2Price = priceNum;
          else if (this.modalGrade === 'GRADE_3') existing.grade3Price = priceNum;
          existing.frequency = this.modalFrequency;
          return updated;
        }
        return rows;
      });
    }
    this.closeSetModal();
  }

  selectRow(row: CropCeilingRow): void {
    // Optionally open modal or view details
  }
}
