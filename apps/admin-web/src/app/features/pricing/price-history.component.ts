import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface HistoryRecordItem {
  id: string;
  listingId: string;
  cropName: string;
  recordType: 'Counter-offer' | 'Fair Price' | 'Retail Price';
  farmerOrWarehouse: string;
  warehouseSubtext?: string;
  isFarmer: boolean;
  originalPrice: number;
  currentPrice: number;
  proposedPrice: number | null;
  dateEffective: string;
  dateSubmitted?: string;
  status: 'Pending' | 'Accepted' | 'Rejected' | 'Active' | 'Updated';
  quantity?: string;
}

export const INITIAL_HISTORY_RECORDS: HistoryRecordItem[] = [
  {
    id: 'h-1',
    listingId: 'LST-2004',
    cropName: 'Tomato',
    recordType: 'Counter-offer',
    farmerOrWarehouse: 'Ramesh Kumar (FMR-0012)',
    warehouseSubtext: 'Ooty Main Warehouse',
    isFarmer: true,
    originalPrice: 28.0,
    currentPrice: 28.0,
    proposedPrice: 32.0,
    dateEffective: 'Effective: —',
    dateSubmitted: 'Submitted: 14 Oct 2026, 13:00',
    status: 'Pending',
    quantity: '120 kg',
  },
  {
    id: 'h-2',
    listingId: 'LST-2011',
    cropName: 'Carrot',
    recordType: 'Counter-offer',
    farmerOrWarehouse: 'Selvi (FMR-0013)',
    warehouseSubtext: 'Coonoor Sub Warehouse',
    isFarmer: true,
    originalPrice: 24.0,
    currentPrice: 24.0,
    proposedPrice: 26.0,
    dateEffective: 'Effective: —',
    dateSubmitted: 'Submitted: 14 Oct 2026, 11:20',
    status: 'Accepted',
    quantity: '85 kg',
  },
  {
    id: 'h-3',
    listingId: 'LST-2018',
    cropName: 'Cabbage',
    recordType: 'Fair Price',
    farmerOrWarehouse: 'Meena (FMR-0021)',
    warehouseSubtext: 'Ooty Main Warehouse',
    isFarmer: true,
    originalPrice: 18.0,
    currentPrice: 20.0,
    proposedPrice: null,
    dateEffective: 'Effective: 12 Oct 2026',
    dateSubmitted: 'Updated: 12 Oct 2026, 10:00',
    status: 'Active',
    quantity: '200 kg',
  },
  {
    id: 'h-4',
    listingId: 'LST-2022',
    cropName: 'Potato',
    recordType: 'Retail Price',
    farmerOrWarehouse: 'Ooty Main Warehouse',
    isFarmer: false,
    originalPrice: 22.0,
    currentPrice: 24.0,
    proposedPrice: 26.0,
    dateEffective: 'Effective: 10 Oct 2026',
    dateSubmitted: 'Updated: 10 Oct 2026, 09:30',
    status: 'Updated',
    quantity: '150 kg',
  },
  {
    id: 'h-5',
    listingId: 'LST-2025',
    cropName: 'Beans',
    recordType: 'Counter-offer',
    farmerOrWarehouse: 'Ramesh Kumar (FMR-0012)',
    warehouseSubtext: 'Coonoor Sub Warehouse',
    isFarmer: true,
    originalPrice: 40.0,
    currentPrice: 40.0,
    proposedPrice: 44.0,
    dateEffective: 'Effective: —',
    dateSubmitted: 'Submitted: 09 Oct 2026, 16:45',
    status: 'Rejected',
    quantity: '60 kg',
  },
  {
    id: 'h-6',
    listingId: 'LST-2030',
    cropName: 'Beetroot',
    recordType: 'Fair Price',
    farmerOrWarehouse: 'TOHFA Admin',
    isFarmer: true,
    originalPrice: 30.0,
    currentPrice: 32.0,
    proposedPrice: null,
    dateEffective: 'Effective: 08 Oct 2026',
    dateSubmitted: 'Updated: 08 Oct 2026, 11:00',
    status: 'Active',
    quantity: '90 kg',
  },
  {
    id: 'h-7',
    listingId: 'LST-2034',
    cropName: 'Capsicum',
    recordType: 'Counter-offer',
    farmerOrWarehouse: 'Selvi (FMR-0013)',
    warehouseSubtext: 'Ooty Main Warehouse',
    isFarmer: true,
    originalPrice: 60.0,
    currentPrice: 60.0,
    proposedPrice: 66.0,
    dateEffective: 'Effective: —',
    dateSubmitted: 'Submitted: 07 Oct 2026, 14:10',
    status: 'Pending',
    quantity: '40 kg',
  },
  {
    id: 'h-8',
    listingId: 'LST-2038',
    cropName: 'Broccoli',
    recordType: 'Retail Price',
    farmerOrWarehouse: 'Coonoor Sub Warehouse',
    isFarmer: false,
    originalPrice: 90.0,
    currentPrice: 92.0,
    proposedPrice: 95.0,
    dateEffective: 'Effective: 06 Oct 2026',
    dateSubmitted: 'Updated: 06 Oct 2026, 15:20',
    status: 'Updated',
    quantity: '50 kg',
  },
  {
    id: 'h-9',
    listingId: 'LST-2041',
    cropName: 'Cauliflower',
    recordType: 'Fair Price',
    farmerOrWarehouse: 'Meena (FMR-0021)',
    warehouseSubtext: 'Ooty Main Warehouse',
    isFarmer: true,
    originalPrice: 36.0,
    currentPrice: 38.0,
    proposedPrice: null,
    dateEffective: 'Effective: 05 Oct 2026',
    dateSubmitted: 'Updated: 05 Oct 2026, 10:15',
    status: 'Active',
    quantity: '75 kg',
  },
  {
    id: 'h-10',
    listingId: 'LST-2045',
    cropName: 'Radish',
    recordType: 'Counter-offer',
    farmerOrWarehouse: 'Ramesh Kumar (FMR-0012)',
    warehouseSubtext: 'Coonoor Sub Warehouse',
    isFarmer: true,
    originalPrice: 20.0,
    currentPrice: 20.0,
    proposedPrice: 22.0,
    dateEffective: 'Effective: —',
    dateSubmitted: 'Submitted: 04 Oct 2026, 09:40',
    status: 'Accepted',
    quantity: '110 kg',
  },
];

@Component({
  selector: 'tohfa-price-history',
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

      .history-icon-badge {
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

      .history-icon-badge .material-symbols-outlined {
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

      /* 3 Stat Cards */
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

      .stat-icon-box {
        width: 38px;
        height: 38px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        background: #fdf3dc;
        color: var(--tohfa-amber, #e48932);
      }

      .stat-icon-box .material-symbols-outlined {
        font-size: 20px;
      }

      .stat-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .stat-num {
        font-size: 24px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.1;
      }

      .stat-lbl {
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      /* Top Search & Filter Trigger Bar */
      .search-filter-bar {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 8px 12px;
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .search-box {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: 1;
        padding: 4px 6px;
      }

      .search-box .material-symbols-outlined {
        color: var(--tohfa-slate, #7a8a80);
        font-size: 20px;
      }

      .search-input {
        border: none;
        outline: none;
        background: transparent;
        font-family: inherit;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
        width: 100%;
      }

      .btn-filter-trigger {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        padding: 8px 16px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-filter-trigger:hover {
        background: #fdf3dc;
        border-color: #fae1b8;
      }

      .btn-filter-trigger.active {
        background: #fdf3dc;
        color: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
      }

      .btn-reset-trigger {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: transparent;
        border: none;
        padding: 8px 12px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        cursor: pointer;
        transition: color 0.15s ease;
      }

      .btn-reset-trigger:hover {
        color: var(--tohfa-amber, #e48932);
      }

      /* Unified Filter Options Card */
      .filter-options-panel {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 18px 20px;
        display: flex;
        flex-direction: column;
        gap: 16px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.03);
        animation: slideDown 0.18s ease-out;
      }

      @keyframes slideDown {
        from {
          opacity: 0;
          transform: translateY(-8px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .filter-panel-title-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 12px;
        border-bottom: 1px solid #f2eee6;
      }

      .filter-panel-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .filter-panel-title .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-amber, #e48932);
      }

      /* Section 1: Record Type Tabs */
      .filter-tabs-section {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }

      .type-tab-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        padding: 9px 18px;
        border-radius: 9px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .type-tab-btn.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: 1px solid var(--tohfa-amber, #e48932);
      }

      .type-tab-btn.inactive {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        color: var(--tohfa-ink, #1d2420);
      }

      .type-tab-btn.inactive:hover {
        background: #fdf3dc;
        border-color: #fae1b8;
      }

      /* Section 2: Dropdowns Grid */
      .dropdowns-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 12px;
      }

      @media (max-width: 1024px) {
        .dropdowns-grid {
          grid-template-columns: repeat(3, 1fr);
        }
      }

      @media (max-width: 640px) {
        .dropdowns-grid {
          grid-template-columns: 1fr;
        }
      }

      .filter-box-field {
        position: relative;
        background: #fdfbf7;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 6px 12px;
        display: flex;
        flex-direction: column;
        justify-content: center;
        transition: border-color 0.15s ease;
      }

      .filter-box-field:hover,
      .filter-box-field:focus-within {
        border-color: var(--tohfa-amber, #e48932);
        background: #ffffff;
      }

      .box-label {
        font-size: 10.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #7a8a80);
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }

      .box-select {
        border: none;
        outline: none;
        background: transparent;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        padding: 2px 20px 2px 0;
        appearance: none;
        -webkit-appearance: none;
        width: 100%;
      }

      .box-chevron {
        position: absolute;
        right: 10px;
        top: 50%;
        transform: translateY(-50%);
        pointer-events: none;
        color: var(--tohfa-slate, #5c6b63);
        font-size: 18px;
      }

      .sub-counter-text {
        font-size: 13px;
        color: var(--tohfa-slate, #5c6b63);
        margin: -4px 2px -6px;
      }

      /* Table Card */
      .table-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: visible; /* allows context menu to overflow cleanly */
      }

      .history-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
      }

      .history-table thead th {
        background: #fdf3dc;
        color: #7d6b53;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        padding: 14px 16px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .history-table tbody td {
        padding: 14px 16px;
        border-bottom: 1px solid #f0ede3;
        vertical-align: middle;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        position: relative;
      }

      .history-table tbody tr:last-child td {
        border-bottom: none;
      }

      .history-table tbody tr:hover {
        background: #fdfbf7;
      }

      .listing-cell {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .mini-thumb {
        width: 22px;
        height: 22px;
        border-radius: 4px;
        background: #f0ece3;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 8px;
        color: #8c9b92;
      }

      .listing-text {
        display: flex;
        flex-direction: column;
        gap: 1px;
      }

      .listing-id {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        font-size: 13px;
      }

      .listing-crop {
        font-size: 11px;
        color: var(--tohfa-slate, #7a8a80);
      }

      /* Record Type Pills */
      .rec-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
        white-space: nowrap;
      }

      .rec-pill.counter-offer {
        background: #fdf3dc;
        color: #b45309;
      }

      .rec-pill.fair-price {
        background: #e0f2fe;
        color: #0369a1;
      }

      .rec-pill.retail-price {
        background: #f3e8ff;
        color: #7e22ce;
      }

      .farmer-cell {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .farmer-title {
        display: flex;
        align-items: center;
        gap: 4px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .farmer-title .material-symbols-outlined {
        font-size: 15px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .warehouse-sub {
        font-size: 11px;
        color: var(--tohfa-slate, #7a8a80);
      }

      .price-range {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .proposed-green {
        font-weight: 700;
        color: #1e8e5a;
      }

      .date-col {
        display: flex;
        flex-direction: column;
        gap: 1px;
        font-size: 11.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      /* Status Badges */
      .status-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11.5px;
        font-weight: 600;
      }

      .status-badge.pending {
        background: #fdf3dc;
        color: #b45309;
      }

      .status-badge.accepted {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .status-badge.active {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .status-badge.updated {
        background: #e0f2fe;
        color: #0369a1;
      }

      .status-badge.rejected {
        background: #fdecec;
        color: #b3261e;
      }

      /* 3-Dots Button */
      .dots-btn {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #7a8a80);
        padding: 6px;
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.15s ease;
      }

      .dots-btn:hover {
        background: #fdf3dc;
        color: var(--tohfa-amber, #e48932);
      }

      /* 3-Dots Context Menu (Image 1) */
      .actions-dropdown-menu {
        position: absolute;
        right: 12px;
        top: calc(100% - 6px);
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.14);
        padding: 6px 0;
        z-index: 200;
        min-width: 215px;
        animation: menuFadeIn 0.14s ease-out;
      }

      @keyframes menuFadeIn {
        from {
          opacity: 0;
          transform: translateY(-4px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .menu-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 9px 16px;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: background 0.15s ease;
        user-select: none;
      }

      .menu-item:hover {
        background: #fdf3dc;
      }

      .menu-item .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .menu-item.accept {
        color: #1e8e5a;
      }

      .menu-item.accept .material-symbols-outlined {
        color: #1e8e5a;
      }

      .menu-item.reject {
        color: #b3261e;
        font-weight: 700;
      }

      .menu-item.reject .material-symbols-outlined {
        color: #b3261e;
      }

      .menu-divider {
        height: 1px;
        background: #f0ede3;
        margin: 4px 0;
      }

      /* Pagination Footer */
      .pagination-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: #ffffff;
        border-top: 1px solid #f0ede3;
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .pager-buttons {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .page-btn {
        width: 28px;
        height: 28px;
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
      }

      .page-btn.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border-color: var(--tohfa-amber, #e48932);
      }

      /* Modal Backdrop & Dialog (Image 2 & Image 3) */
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
        animation: modalZoom 0.18s cubic-bezier(0.16, 1, 0.3, 1);
      }

      @keyframes modalZoom {
        from {
          opacity: 0;
          transform: scale(0.96);
        }
        to {
          opacity: 1;
          transform: scale(1);
        }
      }

      .modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 18px;
      }

      .modal-title {
        font-size: 19px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0;
      }

      .modal-title.counter {
        color: #b45309;
      }

      .modal-close-icon {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #7a8a80);
        font-size: 20px;
        padding: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .modal-rows {
        display: flex;
        flex-direction: column;
        margin-bottom: 20px;
      }

      .modal-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 0;
        border-bottom: 1px solid #f2eee6;
        font-size: 13.5px;
      }

      .modal-row:last-child {
        border-bottom: none;
      }

      .modal-lbl {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .modal-val {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
      }

      .modal-warning-banner {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #fdf3dc;
        border: 1px solid #fae1b8;
        border-radius: 9px;
        padding: 11px 14px;
        font-size: 12.5px;
        font-weight: 600;
        color: #85531b;
        margin-bottom: 18px;
      }

      .modal-warning-banner .material-symbols-outlined {
        font-size: 17px;
        color: var(--tohfa-amber, #e48932);
      }

      .modal-btn-close {
        width: 100%;
        padding: 11px;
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

      .modal-btn-close:hover {
        background: #f7f5ee;
        border-color: #c7bfa9;
      }
    `,
  ],
  template: `
    <div class="container" (click)="closeContextMenu()">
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
          <div class="history-icon-badge">
            <span class="material-symbols-outlined" aria-hidden="true">receipt_long</span>
          </div>
          <div class="title-subtitle">
            <h1 class="page-title">Price History & Counter-Offers</h1>
            <p class="page-subtitle">Review fair prices, retail prices and farmer counter-offers in one place.</p>
          </div>
        </div>
      </div>

      <!-- 3 Stat Cards -->
      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon-box">
            <span class="material-symbols-outlined">balance</span>
          </div>
          <div class="stat-text">
            <span class="stat-num">24</span>
            <span class="stat-lbl">Fair Price Records</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-box">
            <span class="material-symbols-outlined">payments</span>
          </div>
          <div class="stat-text">
            <span class="stat-num">18</span>
            <span class="stat-lbl">Retail Price Records</span>
          </div>
        </div>

        <div class="stat-card">
          <div class="stat-icon-box">
            <span class="material-symbols-outlined">handshake</span>
          </div>
          <div class="stat-text">
            <span class="stat-num">8</span>
            <span class="stat-lbl">Counter-Offers</span>
          </div>
        </div>
      </div>

      <!-- Search & Filter Trigger Bar -->
      <div class="search-filter-bar">
        <div class="search-box">
          <span class="material-symbols-outlined">search</span>
          <input
            type="text"
            class="search-input"
            placeholder="Search crop, scientific name or listing ID..."
            [ngModel]="searchQuery()"
            (ngModelChange)="searchQuery.set($event)"
          />
        </div>

        <!-- Filter Option Button (Toggles Filter Panel) -->
        <button
          type="button"
          class="btn-filter-trigger"
          [class.active]="showFilterOptions()"
          (click)="toggleFilterOptions()"
        >
          <span class="material-symbols-outlined">tune</span>
          <span>Filter</span>
        </button>

        <!-- Reset Button -->
        <button type="button" class="btn-reset-trigger" (click)="resetFilters()">
          <span class="material-symbols-outlined">restart_alt</span>
          <span>Reset</span>
        </button>
      </div>

      <!-- Unified Filter Options Panel -->
      <div class="filter-options-panel" *ngIf="showFilterOptions()">
        <div class="filter-panel-title-row">
          <div class="filter-panel-title">
            <span class="material-symbols-outlined">filter_alt</span>
            <span>Filter Options</span>
          </div>
          <button class="btn-reset-trigger" style="padding: 2px 6px;" (click)="resetFilters()">
            Clear all
          </button>
        </div>

        <!-- Section 1: Record Type Tabs -->
        <div class="filter-tabs-section">
          <button
            type="button"
            class="type-tab-btn"
            [class.active]="selectedTab() === 'all'"
            [class.inactive]="selectedTab() !== 'all'"
            (click)="setTab('all')"
          >
            <span>All Records</span>
          </button>

          <button
            type="button"
            class="type-tab-btn"
            [class.active]="selectedTab() === 'fair-price'"
            [class.inactive]="selectedTab() !== 'fair-price'"
            (click)="setTab('fair-price')"
          >
            <span class="material-symbols-outlined" style="font-size: 17px;">balance</span>
            <span>Fair Price History</span>
          </button>

          <button
            type="button"
            class="type-tab-btn"
            [class.active]="selectedTab() === 'retail-price'"
            [class.inactive]="selectedTab() !== 'retail-price'"
            (click)="setTab('retail-price')"
          >
            <span class="material-symbols-outlined" style="font-size: 17px;">payments</span>
            <span>Retail Price List</span>
          </button>

          <button
            type="button"
            class="type-tab-btn"
            [class.active]="selectedTab() === 'counter-offer'"
            [class.inactive]="selectedTab() !== 'counter-offer'"
            (click)="setTab('counter-offer')"
          >
            <span class="material-symbols-outlined" style="font-size: 17px;">handshake</span>
            <span>Counter-Offers</span>
          </button>
        </div>

        <!-- Section 2: Dropdown Filter Options Grid -->
        <div class="dropdowns-grid">
          <div class="filter-box-field">
            <span class="box-label">Record Type</span>
            <select class="box-select" [(ngModel)]="filterRecordType">
              <option value="">All Record Types</option>
              <option value="Counter-offer">Counter-offer</option>
              <option value="Fair Price">Fair Price</option>
              <option value="Retail Price">Retail Price</option>
            </select>
            <span class="material-symbols-outlined box-chevron">expand_more</span>
          </div>

          <div class="filter-box-field">
            <span class="box-label">Crop</span>
            <select class="box-select" [(ngModel)]="filterCrop">
              <option value="">All Crops</option>
              <option value="Tomato">Tomato</option>
              <option value="Carrot">Carrot</option>
              <option value="Cabbage">Cabbage</option>
              <option value="Beans">Beans</option>
              <option value="Potato">Potato</option>
              <option value="Beetroot">Beetroot</option>
              <option value="Capsicum">Capsicum</option>
              <option value="Broccoli">Broccoli</option>
              <option value="Cauliflower">Cauliflower</option>
              <option value="Radish">Radish</option>
            </select>
            <span class="material-symbols-outlined box-chevron">expand_more</span>
          </div>

          <div class="filter-box-field">
            <span class="box-label">Zone</span>
            <select class="box-select" [(ngModel)]="filterZone">
              <option value="">All Zones</option>
              <option value="Ooty">Ooty</option>
              <option value="Coonoor">Coonoor</option>
            </select>
            <span class="material-symbols-outlined box-chevron">expand_more</span>
          </div>

          <div class="filter-box-field">
            <span class="box-label">Status</span>
            <select class="box-select" [(ngModel)]="filterStatus">
              <option value="">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Accepted">Accepted</option>
              <option value="Active">Active</option>
              <option value="Updated">Updated</option>
              <option value="Rejected">Rejected</option>
            </select>
            <span class="material-symbols-outlined box-chevron">expand_more</span>
          </div>

          <div class="filter-box-field">
            <span class="box-label">Date Range</span>
            <select class="box-select" [(ngModel)]="filterDateRange">
              <option value="Oct 2026">01 Oct 2026 - 31 Oct 2026</option>
              <option value="All Time">All Time</option>
              <option value="Last 7 Days">Last 7 Days</option>
              <option value="Last 30 Days">Last 30 Days</option>
            </select>
            <span class="material-symbols-outlined box-chevron">expand_more</span>
          </div>
        </div>
      </div>

      <div class="sub-counter-text">
        Showing {{ filteredRecords().length }} sample records · All price records
      </div>

      <!-- Table Card -->
      <div class="table-card">
        <table class="history-table">
          <thead>
            <tr>
              <th>LISTING ID / CROP</th>
              <th>RECORD TYPE</th>
              <th>FARMER / WAREHOUSE</th>
              <th>ORIGINAL / CURRENT PRICE</th>
              <th>PROPOSED PRICE</th>
              <th>EFFECTIVE / SUBMITTED DATE</th>
              <th>STATUS</th>
              <th style="width: 36px;"></th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let item of filteredRecords()">
              <td>
                <div class="listing-cell">
                  <span class="mini-thumb">pr</span>
                  <div class="listing-text">
                    <span class="listing-id">{{ item.listingId }}</span>
                    <span class="listing-crop">{{ item.cropName }}</span>
                  </div>
                </div>
              </td>
              <td>
                <span
                  class="rec-pill"
                  [class.counter-offer]="item.recordType === 'Counter-offer'"
                  [class.fair-price]="item.recordType === 'Fair Price'"
                  [class.retail-price]="item.recordType === 'Retail Price'"
                >
                  {{ item.recordType }}
                </span>
              </td>
              <td>
                <div class="farmer-cell">
                  <div class="farmer-title">
                    <span class="material-symbols-outlined" *ngIf="item.isFarmer">person</span>
                    <span class="material-symbols-outlined" *ngIf="!item.isFarmer">home</span>
                    <span>{{ item.farmerOrWarehouse }}</span>
                  </div>
                  <span class="warehouse-sub" *ngIf="item.warehouseSubtext">
                    {{ item.warehouseSubtext }}
                  </span>
                </div>
              </td>
              <td>
                <span class="price-range">
                  ₹{{ item.originalPrice.toFixed(2) }}/kg &rarr; ₹{{ item.currentPrice.toFixed(2) }}/kg
                </span>
              </td>
              <td>
                <span *ngIf="item.proposedPrice" class="proposed-green">
                  ₹{{ item.proposedPrice.toFixed(2) }}/kg
                </span>
                <span *ngIf="!item.proposedPrice" style="color: #8c9b92;">—</span>
              </td>
              <td>
                <div class="date-col">
                  <span>{{ item.dateSubmitted || item.dateEffective }}</span>
                  <span *ngIf="item.dateSubmitted && item.dateEffective">
                    {{ item.dateEffective }}
                  </span>
                </div>
              </td>
              <td>
                <span
                  class="status-badge"
                  [class.pending]="item.status === 'Pending'"
                  [class.accepted]="item.status === 'Accepted'"
                  [class.active]="item.status === 'Active'"
                  [class.updated]="item.status === 'Updated'"
                  [class.rejected]="item.status === 'Rejected'"
                >
                  <span class="material-symbols-outlined" style="font-size: 13px;" *ngIf="item.status === 'Pending'">schedule</span>
                  <span class="material-symbols-outlined" style="font-size: 13px;" *ngIf="item.status === 'Accepted' || item.status === 'Active'">check_circle</span>
                  <span class="material-symbols-outlined" style="font-size: 13px;" *ngIf="item.status === 'Rejected'">cancel</span>
                  <span>{{ item.status }}</span>
                </span>
              </td>
              <td>
                <!-- 3-Dots Action Button -->
                <button
                  class="dots-btn"
                  (click)="toggleRowMenu(item, $event)"
                  title="Actions menu"
                >
                  <span class="material-symbols-outlined">more_vert</span>
                </button>

                <!-- Context Menu (Image 1) -->
                <div
                  class="actions-dropdown-menu"
                  *ngIf="activeMenuRecordId() === item.id"
                  (click)="$event.stopPropagation()"
                >
                  <div class="menu-item" (click)="onViewDetails(item)">
                    <span class="material-symbols-outlined">visibility</span>
                    <span>View Details</span>
                  </div>

                  <div class="menu-item" (click)="onViewPriceHistory(item)">
                    <span class="material-symbols-outlined">bar_chart</span>
                    <span>View Price History</span>
                  </div>

                  <div class="menu-item" (click)="onEditRecord(item)">
                    <span class="material-symbols-outlined">edit</span>
                    <span>Edit Record</span>
                  </div>

                  <div class="menu-divider"></div>

                  <div class="menu-item accept" (click)="onAcceptOffer(item)">
                    <span class="material-symbols-outlined">check_circle</span>
                    <span>Accept Counter-Offer</span>
                  </div>

                  <div class="menu-item reject" (click)="onRejectOffer(item)">
                    <span class="material-symbols-outlined">cancel</span>
                    <span>Reject Counter-Offer</span>
                  </div>

                  <div class="menu-divider"></div>

                  <div class="menu-item" (click)="onViewActivityLog(item)">
                    <span class="material-symbols-outlined">history</span>
                    <span>View Activity Log</span>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>

        <!-- Pagination -->
        <div class="pagination-bar">
          <span>Showing 1–{{ filteredRecords().length }} of 24 records</span>
          <div class="pager-buttons">
            <button class="page-btn active">1</button>
            <button class="page-btn">2</button>
            <button class="page-btn">3</button>
            <button class="page-btn">&gt;</button>
          </div>
        </div>
      </div>
    </div>

    <!-- ======================================================= -->
    <!-- MODAL 1: Counter-offer Details Modal (Image 2)          -->
    <!-- ======================================================= -->
    <div
      class="modal-backdrop"
      *ngIf="showCounterOfferModal() && activeDetailRecord() as rec"
      (click)="closeModals()"
    >
      <div class="modal-card" (click)="$event.stopPropagation()">
        <div class="modal-header">
          <h2 class="modal-title counter">Counter-offer CO-0001</h2>
          <button class="modal-close-icon" (click)="closeModals()">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>

        <div class="modal-rows">
          <div class="modal-row">
            <span class="modal-lbl">Listing</span>
            <span class="modal-val">{{ rec.listingId }}</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Product and grade</span>
            <span class="modal-val">{{ rec.cropName }} · Grade 1</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Quantity</span>
            <span class="modal-val">{{ rec.quantity || '120 kg' }}</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Original listing price</span>
            <span class="modal-val">₹{{ (rec.originalPrice * 2.0).toFixed(2) }}/kg</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Counter-offer price</span>
            <span class="modal-val">
              ₹{{ (rec.proposedPrice ? rec.proposedPrice * 1.7 : 54.0).toFixed(2) }}/kg
            </span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Counter-offer</span>
            <span class="modal-val">1 of 3</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Offered</span>
            <span class="modal-val">14 Oct 2026, 09:00</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Response deadline</span>
            <span class="modal-val">15 Oct 2026, 09:00</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Current status</span>
            <span class="modal-val">{{ rec.status }}</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Recorded response</span>
            <span class="modal-val">None yet</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Decision recorded</span>
            <span class="modal-val">—</span>
          </div>
        </div>

        <div class="modal-warning-banner">
          <span class="material-symbols-outlined">lock</span>
          <span>This record cannot be edited or deleted.</span>
        </div>

        <button class="modal-btn-close" (click)="closeModals()">Close</button>
      </div>
    </div>

    <!-- ======================================================= -->
    <!-- MODAL 2: Price Change Record Modal (Image 3)            -->
    <!-- ======================================================= -->
    <div
      class="modal-backdrop"
      *ngIf="showPriceChangeModal() && activeDetailRecord() as rec"
      (click)="closeModals()"
    >
      <div class="modal-card" (click)="$event.stopPropagation()">
        <div class="modal-header">
          <h2 class="modal-title">Price change PH-0034</h2>
          <button class="modal-close-icon" (click)="closeModals()">
            <span class="material-symbols-outlined">close</span>
          </button>
        </div>

        <div class="modal-rows">
          <div class="modal-row">
            <span class="modal-lbl">Product and grade</span>
            <span class="modal-val">{{ rec.cropName }} · Grade 1</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Price type</span>
            <span class="modal-val">Retail Price</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Previous value</span>
            <span class="modal-val">₹{{ rec.originalPrice.toFixed(2) }}/kg</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">New value</span>
            <span class="modal-val">₹{{ rec.currentPrice.toFixed(2) }}/kg</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Change reason</span>
            <span class="modal-val">Regular review (demo)</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Changed by</span>
            <span class="modal-val">Demo TOHFA Admin</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Recorded</span>
            <span class="modal-val">21 Sep 2026, 10:00</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Effective date</span>
            <span class="modal-val">21 Sep 2026</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Status</span>
            <span class="modal-val">Applied</span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Validation</span>
            <span class="modal-val" style="max-width: 260px; line-height: 1.3;">
              Within the ceiling of ₹{{ (rec.currentPrice + 3).toFixed(2) }}/kg in force on the effective date.
            </span>
          </div>
          <div class="modal-row">
            <span class="modal-lbl">Audit-log reference</span>
            <span class="modal-val">AUD-134</span>
          </div>
        </div>

        <div class="modal-warning-banner">
          <span class="material-symbols-outlined">lock</span>
          <span>This record cannot be edited or deleted.</span>
        </div>

        <button class="modal-btn-close" (click)="closeModals()">Close</button>
      </div>
    </div>
  `,
})
export class PriceHistoryComponent {
  @Output() back = new EventEmitter<void>();

  readonly records = signal<HistoryRecordItem[]>(INITIAL_HISTORY_RECORDS);
  readonly searchQuery = signal<string>('');
  readonly showFilterOptions = signal<boolean>(true);
  readonly selectedTab = signal<'all' | 'fair-price' | 'retail-price' | 'counter-offer'>('counter-offer');

  // Context menu & modal states
  readonly activeMenuRecordId = signal<string | null>(null);
  readonly activeDetailRecord = signal<HistoryRecordItem | null>(null);
  readonly showCounterOfferModal = signal<boolean>(false);
  readonly showPriceChangeModal = signal<boolean>(false);

  filterRecordType = '';
  filterCrop = '';
  filterZone = '';
  filterStatus = '';
  filterDateRange = 'Oct 2026';

  readonly filteredRecords = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const tab = this.selectedTab();
    const recType = this.filterRecordType;
    const crop = this.filterCrop.toLowerCase();
    const zone = this.filterZone.toLowerCase();
    const status = this.filterStatus;

    return this.records().filter((r) => {
      // Tab filter
      if (tab === 'counter-offer' && r.recordType !== 'Counter-offer') return false;
      if (tab === 'fair-price' && r.recordType !== 'Fair Price') return false;
      if (tab === 'retail-price' && r.recordType !== 'Retail Price') return false;

      // Dropdown filters
      if (recType && r.recordType !== recType) return false;
      if (crop && !r.cropName.toLowerCase().includes(crop)) return false;
      if (zone && !r.farmerOrWarehouse.toLowerCase().includes(zone) && !(r.warehouseSubtext?.toLowerCase().includes(zone))) return false;
      if (status && r.status !== status) return false;

      // Text search
      if (
        q &&
        !r.listingId.toLowerCase().includes(q) &&
        !r.cropName.toLowerCase().includes(q) &&
        !r.farmerOrWarehouse.toLowerCase().includes(q)
      ) {
        return false;
      }

      return true;
    });
  });

  toggleFilterOptions(): void {
    this.showFilterOptions.update((v) => !v);
  }

  setTab(tab: 'all' | 'fair-price' | 'retail-price' | 'counter-offer'): void {
    this.selectedTab.set(tab);
    if (tab === 'counter-offer') this.filterRecordType = 'Counter-offer';
    else if (tab === 'fair-price') this.filterRecordType = 'Fair Price';
    else if (tab === 'retail-price') this.filterRecordType = 'Retail Price';
    else this.filterRecordType = '';
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.selectedTab.set('all');
    this.filterRecordType = '';
    this.filterCrop = '';
    this.filterZone = '';
    this.filterStatus = '';
    this.filterDateRange = 'Oct 2026';
  }

  toggleRowMenu(item: HistoryRecordItem, event: Event): void {
    event.stopPropagation();
    if (this.activeMenuRecordId() === item.id) {
      this.activeMenuRecordId.set(null);
    } else {
      this.activeMenuRecordId.set(item.id);
    }
  }

  closeContextMenu(): void {
    this.activeMenuRecordId.set(null);
  }

  onViewDetails(item: HistoryRecordItem): void {
    this.closeContextMenu();
    this.activeDetailRecord.set(item);
    this.showCounterOfferModal.set(true);
  }

  onEditRecord(item: HistoryRecordItem): void {
    this.closeContextMenu();
    this.activeDetailRecord.set(item);
    this.showPriceChangeModal.set(true);
  }

  onViewPriceHistory(item: HistoryRecordItem): void {
    this.closeContextMenu();
    this.setTab('fair-price');
  }

  onAcceptOffer(item: HistoryRecordItem): void {
    this.closeContextMenu();
    this.records.update((items) =>
      items.map((r) => (r.id === item.id ? { ...r, status: 'Accepted' } : r))
    );
  }

  onRejectOffer(item: HistoryRecordItem): void {
    this.closeContextMenu();
    this.records.update((items) =>
      items.map((r) => (r.id === item.id ? { ...r, status: 'Rejected' } : r))
    );
  }

  onViewActivityLog(item: HistoryRecordItem): void {
    this.onEditRecord(item);
  }

  closeModals(): void {
    this.showCounterOfferModal.set(false);
    this.showPriceChangeModal.set(false);
    this.activeDetailRecord.set(null);
  }
}
