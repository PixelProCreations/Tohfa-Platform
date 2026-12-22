import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface PricingOverviewRecord {
  id: string;
  cropName: string;
  grade: string;
  cropIconType: 'tomato' | 'beans' | 'potato' | 'onion' | 'carrot' | 'cabbage' | 'beetroot' | 'capsicum' | 'default';
  category: string;
  fairPriceCeiling: number;
  retailPrice: number | null;
  status: 'COMPLIANT' | 'ACTION_REQUIRED' | 'NO_RETAIL_PRICE';
  lastUpdated: string;
  pricingUnit?: string;
  farmerPurchasePrice?: number;
}

export const INITIAL_PRICING_RECORDS: PricingOverviewRecord[] = [
  {
    id: 'rec-1',
    cropName: 'Tomato',
    grade: 'Grade 1',
    cropIconType: 'tomato',
    category: 'Vegetables',
    fairPriceCeiling: 60.0,
    retailPrice: 55.0,
    status: 'COMPLIANT',
    lastUpdated: '11 Oct 2026, 10:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 42.0,
  },
  {
    id: 'rec-2',
    cropName: 'Tomato',
    grade: 'Grade 2',
    cropIconType: 'tomato',
    category: 'Vegetables',
    fairPriceCeiling: 50.0,
    retailPrice: 50.0,
    status: 'COMPLIANT',
    lastUpdated: '9 Oct 2026, 10:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 38.0,
  },
  {
    id: 'rec-3',
    cropName: 'Tomato',
    grade: 'Grade 3',
    cropIconType: 'tomato',
    category: 'Vegetables',
    fairPriceCeiling: 40.0,
    retailPrice: 45.0,
    status: 'ACTION_REQUIRED',
    lastUpdated: '7 Oct 2026, 10:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 32.0,
  },
  {
    id: 'rec-4',
    cropName: 'Beans',
    grade: 'Grade 1',
    cropIconType: 'beans',
    category: 'Vegetables',
    fairPriceCeiling: 80.0,
    retailPrice: 75.0,
    status: 'COMPLIANT',
    lastUpdated: '5 Oct 2026, 10:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 58.0,
  },
  {
    id: 'rec-5',
    cropName: 'Beans',
    grade: 'Grade 2',
    cropIconType: 'beans',
    category: 'Vegetables',
    fairPriceCeiling: 70.0,
    retailPrice: null,
    status: 'NO_RETAIL_PRICE',
    lastUpdated: '—',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 50.0,
  },
  {
    id: 'rec-6',
    cropName: 'Potato',
    grade: 'Grade 1',
    cropIconType: 'potato',
    category: 'Vegetables',
    fairPriceCeiling: 45.0,
    retailPrice: 40.0,
    status: 'COMPLIANT',
    lastUpdated: '11 Oct 2026, 09:30',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 30.0,
  },
  {
    id: 'rec-7',
    cropName: 'Potato',
    grade: 'Grade 2',
    cropIconType: 'potato',
    category: 'Vegetables',
    fairPriceCeiling: 38.0,
    retailPrice: 35.0,
    status: 'COMPLIANT',
    lastUpdated: '10 Oct 2026, 14:15',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 25.0,
  },
  {
    id: 'rec-8',
    cropName: 'Onion',
    grade: 'Grade 1',
    cropIconType: 'onion',
    category: 'Vegetables',
    fairPriceCeiling: 55.0,
    retailPrice: 50.0,
    status: 'COMPLIANT',
    lastUpdated: '8 Oct 2026, 11:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 36.0,
  },
  {
    id: 'rec-9',
    cropName: 'Onion',
    grade: 'Grade 2',
    cropIconType: 'onion',
    category: 'Vegetables',
    fairPriceCeiling: 45.0,
    retailPrice: 42.0,
    status: 'COMPLIANT',
    lastUpdated: '8 Oct 2026, 11:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 30.0,
  },
  {
    id: 'rec-10',
    cropName: 'Carrot',
    grade: 'Grade 1',
    cropIconType: 'carrot',
    category: 'Vegetables',
    fairPriceCeiling: 75.0,
    retailPrice: 70.0,
    status: 'COMPLIANT',
    lastUpdated: '11 Oct 2026, 10:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 52.0,
  },
  {
    id: 'rec-11',
    cropName: 'Cabbage',
    grade: 'Grade 1',
    cropIconType: 'cabbage',
    category: 'Vegetables',
    fairPriceCeiling: 35.0,
    retailPrice: 32.0,
    status: 'COMPLIANT',
    lastUpdated: '6 Oct 2026, 12:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 22.0,
  },
  {
    id: 'rec-12',
    cropName: 'Beetroot',
    grade: 'Grade 1',
    cropIconType: 'beetroot',
    category: 'Vegetables',
    fairPriceCeiling: 50.0,
    retailPrice: 48.0,
    status: 'COMPLIANT',
    lastUpdated: '5 Oct 2026, 15:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 34.0,
  },
  {
    id: 'rec-13',
    cropName: 'Capsicum',
    grade: 'Grade 1',
    cropIconType: 'capsicum',
    category: 'Vegetables',
    fairPriceCeiling: 90.0,
    retailPrice: 85.0,
    status: 'COMPLIANT',
    lastUpdated: '4 Oct 2026, 16:00',
    pricingUnit: '₹/kg',
    farmerPurchasePrice: 65.0,
  },
];

@Component({
  selector: 'tohfa-market-pricing-overview',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .overview-container {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      /* Top Header */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
        flex-wrap: wrap;
        gap: 12px;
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

      /* Search & Filter Bar */
      .search-filter-card {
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

      .search-box .search-icon {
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
        font-weight: 400;
      }

      .filter-btn {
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

      .filter-btn:hover {
        background: var(--tohfa-page, #f7f5ee);
        color: var(--tohfa-ink, #1d2420);
      }

      .filter-btn .material-symbols-outlined {
        font-size: 20px;
      }

      /* Record Counter */
      .record-counter {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 2px 2px 4px;
      }

      /* Table Card */
      .table-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .overview-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
        font-size: 13px;
      }

      .overview-table thead th {
        background: #fdf3dc;
        color: #7d6b53;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        padding: 14px 18px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .overview-table tbody td {
        padding: 16px 18px;
        border-bottom: 1px solid #f0ede3;
        color: var(--tohfa-ink, #1d2420);
        vertical-align: middle;
      }

      .overview-table tbody tr:last-child td {
        border-bottom: none;
      }

      .overview-table tbody tr:hover {
        background: #fdfbf7;
      }

      /* Crop Cell */
      .crop-cell {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .crop-icon-svg {
        width: 18px;
        height: 18px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .crop-name-grade {
        font-weight: 700;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .category-cell {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .price-strong {
        font-weight: 700;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .price-none {
        color: #8c9b92;
        font-style: normal;
      }

      /* Difference column */
      .diff-below {
        font-weight: 700;
        color: #1e8e5a;
      }

      .diff-over {
        font-weight: 700;
        color: #b3261e;
      }

      .diff-none {
        color: #8c9b92;
      }

      /* Status Pill Badges */
      .status-pill {
        display: inline-flex;
        align-items: center;
        padding: 4px 12px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        line-height: 1.3;
      }

      .status-pill.compliant {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .status-pill.action-required {
        background: #fdecec;
        color: #b3261e;
      }

      .status-pill.no-retail {
        background: #fef7ec;
        color: #c98a02;
      }

      .last-updated-cell {
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
        white-space: nowrap;
      }

      /* Table Actions */
      .actions-cell {
        display: flex;
        align-items: center;
        gap: 8px;
        white-space: nowrap;
      }

      .table-action-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 6px 12px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 7px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .table-action-btn:hover {
        background: #f7f5ee;
        border-color: #c7bfa9;
      }

      .table-action-btn .material-symbols-outlined {
        font-size: 15px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .table-action-btn:hover .material-symbols-outlined {
        color: var(--tohfa-ink, #1d2420);
      }

      /* Modal Backdrop & Dialog */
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

      .pricing-modal {
        background: #ffffff;
        border-radius: 16px;
        width: 100%;
        max-width: 480px;
        box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
        padding: 24px;
        animation: modalPop 0.18s cubic-bezier(0.16, 1, 0.3, 1);
      }

      @keyframes modalPop {
        0% {
          opacity: 0;
          transform: scale(0.95);
        }
        100% {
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

      .modal-details-table {
        width: 100%;
        margin-bottom: 24px;
      }

      .modal-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 0;
        border-bottom: 1px solid #f0ede3;
        font-size: 13.5px;
      }

      .modal-row:last-child {
        border-bottom: none;
      }

      .modal-label {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .modal-value {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
      }

      .modal-close-btn {
        width: 100%;
        padding: 11px 20px;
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

      .modal-close-btn:hover {
        background: #f7f5ee;
        border-color: #c7bfa9;
      }
    `,
  ],
  template: `
    <div class="overview-container">
      <!-- Top Header -->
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
          <h1 class="page-title">Market & Pricing Overview</h1>
        </div>
      </div>

      <!-- Search & Filter Card -->
      <div class="search-filter-card">
        <div class="search-box">
          <span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>
          <input
            type="text"
            class="search-input"
            placeholder="Search common or scientific name"
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)"
          />
        </div>
        <button class="filter-btn" title="Filter results">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        </button>
      </div>

      <!-- Record Counter -->
      <div class="record-counter">
        {{ filteredRecords().length }} of {{ records().length }} pricing records
      </div>

      <!-- Table Card -->
      <div class="table-card">
        <table class="overview-table">
          <thead>
            <tr>
              <th>CROP & GRADE</th>
              <th>CATEGORY</th>
              <th>FAIR PRICE CEILING</th>
              <th>RETAIL PRICE</th>
              <th>DIFFERENCE</th>
              <th>STATUS</th>
              <th>LAST UPDATED</th>
              <th>ACTIONS</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let record of filteredRecords()">
              <!-- Crop & Grade -->
              <td>
                <div class="crop-cell">
                  <!-- Custom cute crop icon -->
                  <span class="crop-icon-svg" *ngIf="record.cropIconType === 'tomato'">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E45832" stroke-width="2.2">
                      <circle cx="12" cy="14" r="8" />
                      <path d="M12 6V3M9 5c1 1 3 1 3 1s2 0 3-1" stroke-linecap="round" />
                    </svg>
                  </span>
                  <span class="crop-icon-svg" *ngIf="record.cropIconType === 'beans'">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1E8E5A" stroke-width="2.2">
                      <path d="M5 19c6-1 12-7 14-14-6 1-12 7-14 14z" />
                      <circle cx="10" cy="13" r="1.5" fill="#1E8E5A" />
                      <circle cx="14" cy="9" r="1.5" fill="#1E8E5A" />
                    </svg>
                  </span>
                  <span class="crop-icon-svg" *ngIf="record.cropIconType !== 'tomato' && record.cropIconType !== 'beans'">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#E48932" stroke-width="2">
                      <circle cx="12" cy="12" r="8" />
                    </svg>
                  </span>
                  <span class="crop-name-grade">{{ record.cropName }} - {{ record.grade }}</span>
                </div>
              </td>

              <!-- Category -->
              <td class="category-cell">{{ record.category }}</td>

              <!-- Fair Price Ceiling -->
              <td>
                <span class="price-strong">₹{{ record.fairPriceCeiling.toFixed(2) }}/kg</span>
              </td>

              <!-- Retail Price -->
              <td>
                <span *ngIf="record.retailPrice !== null" class="price-strong">
                  ₹{{ record.retailPrice.toFixed(2) }}/kg
                </span>
                <span *ngIf="record.retailPrice === null" class="price-none">Retail none</span>
              </td>

              <!-- Difference -->
              <td>
                <ng-container *ngIf="record.retailPrice !== null">
                  <span *ngIf="record.fairPriceCeiling >= record.retailPrice" class="diff-below">
                    ₹{{ (record.fairPriceCeiling - record.retailPrice).toFixed(2) }} below
                  </span>
                  <span *ngIf="record.fairPriceCeiling < record.retailPrice" class="diff-over">
                    Over by ₹{{ (record.retailPrice - record.fairPriceCeiling).toFixed(2) }}
                  </span>
                </ng-container>
                <span *ngIf="record.retailPrice === null" class="diff-none">Difference not comparable</span>
              </td>

              <!-- Status -->
              <td>
                <span *ngIf="record.status === 'COMPLIANT'" class="status-pill compliant">Compliant</span>
                <span *ngIf="record.status === 'ACTION_REQUIRED'" class="status-pill action-required">Action required</span>
                <span *ngIf="record.status === 'NO_RETAIL_PRICE'" class="status-pill no-retail">No retail price</span>
              </td>

              <!-- Last Updated -->
              <td class="last-updated-cell">{{ record.lastUpdated }}</td>

              <!-- Actions -->
              <td>
                <div class="actions-cell">
                  <button class="table-action-btn" (click)="openViewModal(record)">
                    <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                    <span>View</span>
                  </button>
                  <button class="table-action-btn" (click)="editPrice.emit(record)">
                    <span class="material-symbols-outlined" aria-hidden="true">edit</span>
                    <span>Edit Price</span>
                  </button>
                  <button class="table-action-btn" (click)="breakdown.emit(record)">
                    <span class="material-symbols-outlined" aria-hidden="true">bar_chart</span>
                    <span>Breakdown</span>
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Pricing Details Modal (Screen 2) -->
    <div class="modal-backdrop" *ngIf="selectedViewRecord()" (click)="closeViewModal()">
      <div class="pricing-modal" (click)="$event.stopPropagation()">
        <h2 class="modal-title">Pricing details</h2>

        <div class="modal-details-table" *ngIf="selectedViewRecord() as r">
          <div class="modal-row">
            <span class="modal-label">Product</span>
            <span class="modal-value">{{ r.cropName }}</span>
          </div>

          <div class="modal-row">
            <span class="modal-label">Category</span>
            <span class="modal-value">{{ r.category }}</span>
          </div>

          <div class="modal-row">
            <span class="modal-label">Grade</span>
            <span class="modal-value">{{ r.grade }}</span>
          </div>

          <div class="modal-row">
            <span class="modal-label">Fair price ceiling</span>
            <span class="modal-value">₹{{ r.fairPriceCeiling.toFixed(2) }}/kg</span>
          </div>

          <div class="modal-row">
            <span class="modal-label">Retail price</span>
            <span class="modal-value">
              {{ r.retailPrice !== null ? '₹' + r.retailPrice.toFixed(2) + '/kg' : 'None' }}
            </span>
          </div>

          <div class="modal-row">
            <span class="modal-label">Status</span>
            <span class="modal-value">
              <span *ngIf="r.status === 'COMPLIANT'" class="status-pill compliant">Compliant</span>
              <span *ngIf="r.status === 'ACTION_REQUIRED'" class="status-pill action-required">Action required</span>
              <span *ngIf="r.status === 'NO_RETAIL_PRICE'" class="status-pill no-retail">No retail price</span>
            </span>
          </div>

          <div class="modal-row">
            <span class="modal-label">Last updated</span>
            <span class="modal-value">{{ r.lastUpdated }}</span>
          </div>
        </div>

        <button class="modal-close-btn" (click)="closeViewModal()">Close</button>
      </div>
    </div>
  `,
})
export class MarketPricingOverviewComponent {
  @Input() set initialRecords(val: PricingOverviewRecord[] | null) {
    if (val && val.length > 0) {
      this.records.set(val);
    }
  }

  readonly records = signal<PricingOverviewRecord[]>(INITIAL_PRICING_RECORDS);
  @Output() back = new EventEmitter<void>();
  @Output() editPrice = new EventEmitter<PricingOverviewRecord>();
  @Output() breakdown = new EventEmitter<PricingOverviewRecord>();

  readonly searchQuery = signal<string>('');
  readonly selectedViewRecord = signal<PricingOverviewRecord | null>(null);

  readonly filteredRecords = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const list = this.records();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.cropName.toLowerCase().includes(q) ||
        r.grade.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
    );
  });

  openViewModal(record: PricingOverviewRecord): void {
    this.selectedViewRecord.set(record);
  }

  closeViewModal(): void {
    this.selectedViewRecord.set(null);
  }
}
