import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface RetailCropGradeItem {
  id: string;
  cropName: string;
  grade: string;
  ceilingPrice: number;
  retailPrice: number;
  effectiveFrom: string;
  updatedBy: string;
  status: 'Within ceiling' | 'Action required';
}

@Component({
  selector: 'tohfa-retail-pricing',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .container {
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

      /* Search & Filter Bar */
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

      .filter-btn {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #5c6b63);
        display: flex;
        align-items: center;
        padding: 6px;
      }

      .record-counter {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 2px 2px -4px;
      }

      /* 2 Columns Layout */
      .layout-grid {
        display: grid;
        grid-template-columns: 1fr 380px;
        gap: 20px;
        align-items: flex-start;
      }

      @media (max-width: 980px) {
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

      .retail-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
      }

      .retail-table thead th {
        background: #fdf3dc;
        color: #7d6b53;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        padding: 14px 16px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .retail-table tbody td {
        padding: 16px 16px;
        border-bottom: 1px solid #f0ede3;
        vertical-align: middle;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .retail-table tbody tr {
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .retail-table tbody tr:hover {
        background: #fdfbf7;
      }

      .retail-table tbody tr.selected {
        background: #fdfbf7;
        position: relative;
      }

      .crop-cell {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .crop-thumb-box {
        width: 32px;
        height: 32px;
        background: #f4f0e6;
        border: 1px dashed #d5cebf;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 9px;
        color: #8c9b92;
        flex-shrink: 0;
      }

      .crop-info {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .crop-name {
        font-weight: 700;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .crop-grade {
        font-size: 11.5px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .price-strong {
        font-weight: 700;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .diff-positive {
        font-weight: 700;
        color: #1e8e5a;
      }

      .diff-negative {
        font-weight: 700;
        color: #b3261e;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 12px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        white-space: nowrap;
      }

      .status-pill.within {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .status-pill.action {
        background: #fdecec;
        color: #b3261e;
      }

      /* Right Column Cards */
      .right-column {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .edit-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .card-strip-header {
        background: #fdf3dc;
        padding: 13px 18px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
        font-size: 14.5px;
        font-weight: 700;
        color: #85531b;
      }

      .edit-card-body {
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .edit-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13.5px;
        padding: 4px 0;
      }

      .edit-lbl {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .edit-val {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .form-input-group {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin: 6px 0;
      }

      .form-label {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .form-input {
        width: 100%;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 10px 14px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        box-sizing: border-box;
        outline: none;
      }

      .form-input:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .btn-save-price {
        width: 100%;
        padding: 12px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 9px;
        font-family: inherit;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        margin-top: 6px;
        transition: all 0.15s ease;
      }

      .btn-save-price:hover {
        background: #c97420;
      }

      /* Warning Action Card (Carrot Grade 1 in design) */
      .action-warning-card {
        background: #fff8f8;
        border: 1.5px solid #f8c9c7;
        border-radius: 12px;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .warning-card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .warning-crop-title {
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .warning-ceiling-line {
        font-size: 12.5px;
        font-weight: 700;
        color: #b3261e;
      }

      .warning-explanation {
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
        line-height: 1.4;
      }

      .btn-edit-warning {
        width: 100%;
        padding: 11px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 9px;
        font-family: inherit;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-edit-warning:hover {
        background: #c97420;
      }
    `,
  ],
  template: `
    <div class="container">
      <!-- Header -->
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
          <div class="tag-badge">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
              <line x1="7" y1="7" x2="7.01" y2="7" />
            </svg>
          </div>
          <div class="title-subtitle">
            <h1 class="page-title">Retail Price Management</h1>
            <p class="page-subtitle">Manage retail prices against fair price ceilings for produce grades.</p>
          </div>
        </div>
      </div>

      <!-- Search Bar -->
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
        <button class="filter-btn">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        </button>
      </div>

      <div class="record-counter">{{ filteredRows().length }} grades</div>

      <!-- 2 Columns Grid -->
      <div class="layout-grid">
        <!-- Left Table -->
        <div class="table-card">
          <table class="retail-table">
            <thead>
              <tr>
                <th>CROP - GRADE</th>
                <th>CEILING PRICE</th>
                <th>RETAIL PRICE</th>
                <th>DIFFERENCE</th>
                <th>EFFECTIVE FROM</th>
                <th>UPDATED BY</th>
                <th>STATUS</th>
              </tr>
            </thead>
            <tbody>
              <tr
                *ngFor="let row of filteredRows()"
                [class.selected]="selectedRow().id === row.id"
                (click)="selectRow(row)"
              >
                <td>
                  <div class="crop-cell">
                    <span class="crop-thumb-box">photo</span>
                    <div class="crop-info">
                      <span class="crop-name">{{ row.cropName }}</span>
                      <span class="crop-grade">{{ row.grade }}</span>
                    </div>
                  </div>
                </td>
                <td>
                  <span class="price-strong">₹{{ row.ceilingPrice.toFixed(2) }}</span>
                </td>
                <td>
                  <span class="price-strong">₹{{ row.retailPrice.toFixed(2) }}</span>
                </td>
                <td>
                  <span
                    [class.diff-positive]="row.ceilingPrice >= row.retailPrice"
                    [class.diff-negative]="row.ceilingPrice < row.retailPrice"
                  >
                    <ng-container *ngIf="row.ceilingPrice >= row.retailPrice">
                      ₹{{ (row.ceilingPrice - row.retailPrice).toFixed(2) }}
                    </ng-container>
                    <ng-container *ngIf="row.ceilingPrice < row.retailPrice">
                      -₹{{ (row.retailPrice - row.ceilingPrice).toFixed(2) }}
                    </ng-container>
                  </span>
                </td>
                <td>{{ row.effectiveFrom }}</td>
                <td>{{ row.updatedBy }}</td>
                <td>
                  <span
                    class="status-pill"
                    [class.within]="row.status === 'Within ceiling'"
                    [class.action]="row.status === 'Action required'"
                  >
                    {{ row.status }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Right Column Cards -->
        <div class="right-column">
          <!-- Card 1: Edit Price -->
          <div class="edit-card">
            <div class="card-strip-header">
              <span>Edit price — {{ selectedRow().cropName }} - {{ selectedRow().grade }}</span>
            </div>
            <div class="edit-card-body">
              <div class="edit-row">
                <span class="edit-lbl">Current price</span>
                <span class="edit-val">₹{{ selectedRow().retailPrice.toFixed(2) }}</span>
              </div>

              <div class="edit-row">
                <span class="edit-lbl">Ceiling in force</span>
                <span class="edit-val">₹{{ selectedRow().ceilingPrice.toFixed(2) }}</span>
              </div>

              <div class="form-input-group">
                <label class="form-label">New price *</label>
                <input
                  type="number"
                  step="0.5"
                  class="form-input"
                  [ngModel]="inputNewPrice()"
                  (ngModelChange)="onPriceInput($event)"
                />
              </div>

              <div class="edit-row">
                <span class="edit-lbl">Proposed</span>
                <span class="edit-val">₹{{ proposedPrice().toFixed(2) }}</span>
              </div>

              <div class="edit-row">
                <span class="edit-lbl">Difference from ceiling</span>
                <span
                  class="edit-val"
                  [style.color]="difference() >= 0 ? '#1E8E5A' : '#B3261E'"
                >
                  <ng-container *ngIf="difference() >= 0">
                    ₹{{ difference().toFixed(2) }} below
                  </ng-container>
                  <ng-container *ngIf="difference() < 0">
                    Over by ₹{{ (-difference()).toFixed(2) }}
                  </ng-container>
                </span>
              </div>

              <div class="edit-row">
                <span class="edit-lbl">Status</span>
                <span
                  class="edit-val"
                  [style.color]="difference() >= 0 ? '#1E8E5A' : '#B3261E'"
                >
                  {{ difference() >= 0 ? 'Within ceiling' : 'Exceeds ceiling' }}
                </span>
              </div>

              <button class="btn-save-price" (click)="savePrice()">Save Price</button>
            </div>
          </div>

          <!-- Card 2: Action Required Warning Card (Carrot Grade 1 in design) -->
          <div class="action-warning-card">
            <div class="warning-card-header">
              <span class="warning-crop-title">Carrot - Grade 1</span>
              <span class="status-pill action">Action required</span>
            </div>
            <div class="warning-ceiling-line">
              Ceiling ₹70.00 · Retail ₹74.00 · Diff -₹4.00
            </div>
            <p class="warning-explanation">
              The ceiling was lowered; the price was not rewritten automatically.
            </p>
            <button class="btn-edit-warning" (click)="selectCarrot()">Edit Retail Price</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class RetailPricingComponent {
  @Output() back = new EventEmitter<void>();

  readonly searchQuery = signal<string>('');

  readonly rows = signal<RetailCropGradeItem[]>([
    {
      id: 'rp-1',
      cropName: 'Tomato',
      grade: 'Grade 1',
      ceilingPrice: 60.0,
      retailPrice: 55.0,
      effectiveFrom: '10 Oct 2026',
      updatedBy: 'Priya Nair',
      status: 'Within ceiling',
    },
    {
      id: 'rp-2',
      cropName: 'Carrot',
      grade: 'Grade 1',
      ceilingPrice: 70.0,
      retailPrice: 74.0,
      effectiveFrom: '—',
      updatedBy: '—',
      status: 'Action required',
    },
    {
      id: 'rp-3',
      cropName: 'Onion',
      grade: 'Grade 1',
      ceilingPrice: 50.0,
      retailPrice: 50.0,
      effectiveFrom: '05 Oct 2026',
      updatedBy: 'Ramesh K.',
      status: 'Within ceiling',
    },
    {
      id: 'rp-4',
      cropName: 'Potato',
      grade: 'Grade 1',
      ceilingPrice: 45.0,
      retailPrice: 44.0,
      effectiveFrom: '08 Oct 2026',
      updatedBy: 'Priya Nair',
      status: 'Within ceiling',
    },
  ]);

  readonly selectedRow = signal<RetailCropGradeItem>(this.rows()[0]!);
  readonly inputNewPrice = signal<number>(58.0);

  readonly proposedPrice = computed(() => {
    return this.inputNewPrice() || this.selectedRow().retailPrice;
  });

  readonly difference = computed(() => {
    return this.selectedRow().ceilingPrice - this.proposedPrice();
  });

  readonly filteredRows = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const list = this.rows();
    if (!q) return list;
    return list.filter(
      (r) => r.cropName.toLowerCase().includes(q) || r.grade.toLowerCase().includes(q)
    );
  });

  selectRow(row: RetailCropGradeItem): void {
    this.selectedRow.set(row);
    this.inputNewPrice.set(row.retailPrice);
  }

  selectCarrot(): void {
    const carrot = this.rows().find((r) => r.cropName === 'Carrot');
    if (carrot) {
      this.selectRow(carrot);
    }
  }

  onPriceInput(val: number): void {
    this.inputNewPrice.set(val);
  }

  savePrice(): void {
    const p = this.proposedPrice();
    const curr = this.selectedRow();
    this.rows.update((items) =>
      items.map((item) => {
        if (item.id !== curr.id) return item;
        const diff = item.ceilingPrice - p;
        return {
          ...item,
          retailPrice: p,
          status: diff >= 0 ? 'Within ceiling' : 'Action required',
          updatedBy: 'Demo Admin',
          effectiveFrom: '14 Oct 2026',
        };
      })
    );
    this.selectedRow.update((r) => ({
      ...r,
      retailPrice: p,
      status: r.ceilingPrice >= p ? 'Within ceiling' : 'Action required',
    }));
  }
}
