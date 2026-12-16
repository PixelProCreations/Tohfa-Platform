import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { PayoutsComponent } from './payouts.component';

export type DateRangePreset = '7d' | '30d' | '90d' | 'year';

interface FinanceKpi {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly icon: string;
  readonly actionId?: string;
}

interface BarMetric {
  readonly label: string;
  readonly displayValue: string;
  readonly percent: number;
  readonly color: 'green' | 'amber' | 'ochre' | 'red';
}

interface WarehouseAmount {
  readonly warehouse: string;
  readonly amount: string;
}

interface RecentTransaction {
  readonly title: string;
  readonly details: string;
  readonly status: 'Collected' | 'Pending' | 'Failed';
}

interface QuickActionItem {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
}

interface PeriodDataset {
  readonly kpis: readonly FinanceKpi[];
  readonly cashflowBars: readonly BarMetric[];
  readonly paymentStatusBars: readonly BarMetric[];
  readonly warehouses: readonly WarehouseAmount[];
  readonly transactions: readonly RecentTransaction[];
}

const PERIOD_DATA: Readonly<Record<DateRangePreset, PeriodDataset>> = {
  '30d': {
    kpis: [
      { id: 'sales', label: 'SALES', value: '₹2,14,600.00', icon: 'payments' },
      { id: 'purchase', label: 'FARMER PURCHASE VALUE', value: '₹1,38,900.00', icon: 'shopping_basket' },
      { id: 'dues', label: 'OUTSTANDING DUES', value: '₹32,450.00', icon: 'receipt_long', actionId: 'dues-payouts' },
      { id: 'expenses', label: 'EXPENSES', value: '₹18,200.00', icon: 'bar_chart' },
      { id: 'wallet', label: 'WALLET LIABILITY', value: '₹9,340.00', icon: 'account_balance_wallet', actionId: 'customer-wallet' },
      { id: 'pending-payouts', label: 'PENDING PAYOUTS', value: '6', icon: 'payments', actionId: 'dues-payouts' },
      { id: 'refunds', label: 'REFUNDS', value: '₹1,840.00', icon: 'undo' },
      { id: 'net-summary', label: 'NET FINANCIAL SUMMARY', value: '₹3,840.00', icon: 'calculate' },
    ],
    cashflowBars: [
      { label: 'Revenue', displayValue: '₹2,14,600', percent: 94, color: 'green' },
      { label: 'Purchase', displayValue: '₹1,38,900', percent: 61, color: 'amber' },
      { label: 'Expense', displayValue: '₹18,200', percent: 9, color: 'ochre' },
    ],
    paymentStatusBars: [
      { label: 'Collected', displayValue: '18', percent: 75, color: 'green' },
      { label: 'Pending', displayValue: '5', percent: 21, color: 'ochre' },
      { label: 'Failed', displayValue: '1', percent: 4.5, color: 'red' },
    ],
    warehouses: [
      { warehouse: 'Main Warehouse, Ooty', amount: '₹1,20,400.00' },
      { warehouse: 'Coonoor', amount: '₹58,200.00' },
      { warehouse: 'Kotagiri / Gudalur', amount: '₹36,000.00' },
    ],
    transactions: [
      {
        title: 'SO-0013 · Sale',
        details: '₹12,560.00 · Nilgiri Fresh Traders · 1 Oct 2026',
        status: 'Collected',
      },
      {
        title: 'PY-0005 · Payout',
        details: '₹3,300.00 · Kumar · 6 Oct 2026',
        status: 'Failed',
      },
    ],
  },
  '7d': {
    kpis: [
      { id: 'sales', label: 'SALES', value: '₹58,400.00', icon: 'payments' },
      { id: 'purchase', label: 'FARMER PURCHASE VALUE', value: '₹36,200.00', icon: 'shopping_basket' },
      { id: 'dues', label: 'OUTSTANDING DUES', value: '₹11,800.00', icon: 'receipt_long', actionId: 'dues-payouts' },
      { id: 'expenses', label: 'EXPENSES', value: '₹4,950.00', icon: 'bar_chart' },
      { id: 'wallet', label: 'WALLET LIABILITY', value: '₹9,340.00', icon: 'account_balance_wallet', actionId: 'customer-wallet' },
      { id: 'pending-payouts', label: 'PENDING PAYOUTS', value: '2', icon: 'payments', actionId: 'dues-payouts' },
      { id: 'refunds', label: 'REFUNDS', value: '₹420.00', icon: 'undo' },
      { id: 'net-summary', label: 'NET FINANCIAL SUMMARY', value: '₹1,240.00', icon: 'calculate' },
    ],
    cashflowBars: [
      { label: 'Revenue', displayValue: '₹58,400', percent: 94, color: 'green' },
      { label: 'Purchase', displayValue: '₹36,200', percent: 58, color: 'amber' },
      { label: 'Expense', displayValue: '₹4,950', percent: 8, color: 'ochre' },
    ],
    paymentStatusBars: [
      { label: 'Collected', displayValue: '6', percent: 75, color: 'green' },
      { label: 'Pending', displayValue: '2', percent: 25, color: 'ochre' },
      { label: 'Failed', displayValue: '0', percent: 0, color: 'red' },
    ],
    warehouses: [
      { warehouse: 'Main Warehouse, Ooty', amount: '₹32,100.00' },
      { warehouse: 'Coonoor', amount: '₹16,800.00' },
      { warehouse: 'Kotagiri / Gudalur', amount: '₹9,500.00' },
    ],
    transactions: [
      {
        title: 'SO-0013 · Sale',
        details: '₹12,560.00 · Nilgiri Fresh Traders · 1 Oct 2026',
        status: 'Collected',
      },
      {
        title: 'PY-0005 · Payout',
        details: '₹3,300.00 · Kumar · 6 Oct 2026',
        status: 'Failed',
      },
    ],
  },
  '90d': {
    kpis: [
      { id: 'sales', label: 'SALES', value: '₹6,42,800.00', icon: 'payments' },
      { id: 'purchase', label: 'FARMER PURCHASE VALUE', value: '₹4,11,500.00', icon: 'shopping_basket' },
      { id: 'dues', label: 'OUTSTANDING DUES', value: '₹48,900.00', icon: 'receipt_long', actionId: 'dues-payouts' },
      { id: 'expenses', label: 'EXPENSES', value: '₹52,400.00', icon: 'bar_chart' },
      { id: 'wallet', label: 'WALLET LIABILITY', value: '₹14,620.00', icon: 'account_balance_wallet', actionId: 'customer-wallet' },
      { id: 'pending-payouts', label: 'PENDING PAYOUTS', value: '11', icon: 'payments', actionId: 'dues-payouts' },
      { id: 'refunds', label: 'REFUNDS', value: '₹4,180.00', icon: 'undo' },
      { id: 'net-summary', label: 'NET FINANCIAL SUMMARY', value: '₹11,420.00', icon: 'calculate' },
    ],
    cashflowBars: [
      { label: 'Revenue', displayValue: '₹6,42,800', percent: 94, color: 'green' },
      { label: 'Purchase', displayValue: '₹4,11,500', percent: 60, color: 'amber' },
      { label: 'Expense', displayValue: '₹52,400', percent: 8, color: 'ochre' },
    ],
    paymentStatusBars: [
      { label: 'Collected', displayValue: '54', percent: 78, color: 'green' },
      { label: 'Pending', displayValue: '12', percent: 17, color: 'ochre' },
      { label: 'Failed', displayValue: '3', percent: 5, color: 'red' },
    ],
    warehouses: [
      { warehouse: 'Main Warehouse, Ooty', amount: '₹3,56,200.00' },
      { warehouse: 'Coonoor', amount: '₹1,74,600.00' },
      { warehouse: 'Kotagiri / Gudalur', amount: '₹1,12,000.00' },
    ],
    transactions: [
      {
        title: 'SO-0013 · Sale',
        details: '₹12,560.00 · Nilgiri Fresh Traders · 1 Oct 2026',
        status: 'Collected',
      },
      {
        title: 'PY-0005 · Payout',
        details: '₹3,300.00 · Kumar · 6 Oct 2026',
        status: 'Failed',
      },
    ],
  },
  year: {
    kpis: [
      { id: 'sales', label: 'SALES', value: '₹24,86,000.00', icon: 'payments' },
      { id: 'purchase', label: 'FARMER PURCHASE VALUE', value: '₹16,12,400.00', icon: 'shopping_basket' },
      { id: 'dues', label: 'OUTSTANDING DUES', value: '₹32,450.00', icon: 'receipt_long', actionId: 'dues-payouts' },
      { id: 'expenses', label: 'EXPENSES', value: '₹2,14,800.00', icon: 'bar_chart' },
      { id: 'wallet', label: 'WALLET LIABILITY', value: '₹18,900.00', icon: 'account_balance_wallet', actionId: 'customer-wallet' },
      { id: 'pending-payouts', label: 'PENDING PAYOUTS', value: '6', icon: 'payments', actionId: 'dues-payouts' },
      { id: 'refunds', label: 'REFUNDS', value: '₹14,250.00', icon: 'undo' },
      { id: 'net-summary', label: 'NET FINANCIAL SUMMARY', value: '₹42,600.00', icon: 'calculate' },
    ],
    cashflowBars: [
      { label: 'Revenue', displayValue: '₹24,86,000', percent: 94, color: 'green' },
      { label: 'Purchase', displayValue: '₹16,12,400', percent: 61, color: 'amber' },
      { label: 'Expense', displayValue: '₹2,14,800', percent: 8.5, color: 'ochre' },
    ],
    paymentStatusBars: [
      { label: 'Collected', displayValue: '212', percent: 84, color: 'green' },
      { label: 'Pending', displayValue: '31', percent: 12, color: 'ochre' },
      { label: 'Failed', displayValue: '9', percent: 4, color: 'red' },
    ],
    warehouses: [
      { warehouse: 'Main Warehouse, Ooty', amount: '₹13,94,000.00' },
      { warehouse: 'Coonoor', amount: '₹6,78,000.00' },
      { warehouse: 'Kotagiri / Gudalur', amount: '₹4,14,000.00' },
    ],
    transactions: [
      {
        title: 'SO-0013 · Sale',
        details: '₹12,560.00 · Nilgiri Fresh Traders · 1 Oct 2026',
        status: 'Collected',
      },
      {
        title: 'PY-0005 · Payout',
        details: '₹3,300.00 · Kumar · 6 Oct 2026',
        status: 'Failed',
      },
    ],
  },
};

const QUICK_ACTIONS: readonly QuickActionItem[] = [
  { id: 'dues-payouts', label: 'Dues & Payouts', icon: 'payments' },
  { id: 'sales-income', label: 'Sales Income & Revenue', icon: 'trending_up' },
  { id: 'profit-loss', label: 'Profit & Loss', icon: 'monetization_on' },
  { id: 'expenses', label: 'Expenses', icon: 'receipt' },
  { id: 'revenue-expenses', label: 'Revenue & Expenses', icon: 'account_balance' },
  { id: 'customer-wallet', label: 'Customer Wallet', icon: 'account_balance_wallet' },
  { id: 'review-returns', label: 'Review Returns', icon: 'inventory_2' },
  { id: 'payout-transactions', label: 'Payout Transactions list', icon: 'swap_horiz' },
  { id: 'payout-batches', label: 'Payout Batch list', icon: 'fact_check' },
  { id: 'history', label: 'History', icon: 'history' },
  { id: 'report-export', label: 'Report & Export', icon: 'download' },
  { id: 'add-expense', label: 'Add Expense', icon: 'add_circle_outline' },
  { id: 'payment-method', label: 'Payment Method', icon: 'credit_card' },
  { id: 'invoice-billing', label: 'Invoice & Billing', icon: 'request_quote' },
];

@Component({
  selector: 'tohfa-accounts-finance-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, PayoutsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink, #1d2420);
      }

      .finance-page {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      /* ── Top Header ── */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
        margin-bottom: 2px;
      }

      .header-left {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .header-icon-badge {
        width: 44px;
        height: 44px;
        border-radius: 11px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-amber, #e48932);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .header-icon-badge .material-symbols-outlined {
        font-size: 22px;
      }

      .page-title {
        margin: 0;
        font-size: var(--fs-title, 22px);
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.2;
        letter-spacing: -0.02em;
      }

      .page-subtitle {
        margin: 3px 0 0;
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 400;
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .range-select-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-md, 10px);
        padding: 0 10px 0 12px;
        height: 38px;
      }

      .range-cal-icon {
        font-size: 16px;
        color: var(--tohfa-slate, #5c6b63);
        margin-right: 6px;
        pointer-events: none;
      }

      .range-select {
        appearance: none;
        -webkit-appearance: none;
        border: none;
        background: transparent;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        padding-right: 20px;
        cursor: pointer;
        outline: none;
        height: 100%;
      }

      .range-chevron {
        position: absolute;
        right: 8px;
        font-size: 17px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .export-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 38px;
        padding: 0 16px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-md, 10px);
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .export-btn:hover {
        border-color: var(--tohfa-amber, #e48932);
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-brown, #8a4e15);
      }

      .export-btn .material-symbols-outlined {
        font-size: 16px;
      }

      /* ── 8 KPI Cards Grid (2 rows of 4) ── */
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
      }

      @media (max-width: 1100px) {
        .kpi-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      @media (max-width: 600px) {
        .kpi-grid {
          grid-template-columns: 1fr;
        }
      }

      .kpi-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 15px 16px;
        display: flex;
        align-items: center;
        gap: 13px;
        min-width: 0;
        transition: border-color 0.15s ease;
      }

      .kpi-card.clickable {
        cursor: pointer;
      }

      .kpi-card.clickable:hover {
        border-color: var(--tohfa-amber, #e48932);
      }

      .kpi-chip {
        width: 38px;
        height: 38px;
        border-radius: 9px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-amber, #e48932);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .kpi-chip .material-symbols-outlined {
        font-size: 19px;
      }

      .kpi-text {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 0;
      }

      .kpi-label {
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.4px;
        text-transform: uppercase;
        color: var(--tohfa-slate, #5c6b63);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .kpi-value {
        font-size: 18px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.15;
        font-variant-numeric: tabular-nums;
      }

      /* ── Info Notice Banner ── */
      .info-banner {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 14px;
        border-radius: 10px;
        background: var(--info-bg, #e4edf5);
        border: 1px solid var(--info-bd, #d7e8f5);
        color: var(--info, #2c6fb0);
        font-size: 12px;
        font-weight: 500;
        line-height: 1.4;
      }

      .info-banner .material-symbols-outlined {
        font-size: 17px;
        flex-shrink: 0;
      }

      /* ── Progress Charts Row (50% / 50%) ── */
      .charts-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
      }

      @media (max-width: 900px) {
        .charts-grid {
          grid-template-columns: 1fr;
        }
      }

      .section-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .card-title {
        margin: 0;
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.3;
      }

      .bars-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .bar-row {
        display: grid;
        grid-template-columns: 76px 1fr 78px;
        align-items: center;
        gap: 12px;
      }

      .bar-label {
        font-size: 12px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
        white-space: nowrap;
      }

      .bar-track {
        width: 100%;
        height: 8px;
        border-radius: 999px;
        background: var(--tohfa-divider, #f0eee4);
        overflow: hidden;
      }

      .bar-fill {
        height: 100%;
        border-radius: 999px;
        transition: width 0.25s ease;
      }

      .bar-fill.green {
        background: var(--ok, #1e8e5a);
      }

      .bar-fill.amber {
        background: var(--tohfa-amber, #e48932);
      }

      .bar-fill.ochre {
        background: var(--warn, #c98a02);
      }

      .bar-fill.red {
        background: var(--err, #b3261e);
      }

      .bar-value {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      /* ── Tables Row (By warehouse | Recent transactions) ── */
      .tables-grid {
        display: grid;
        grid-template-columns: 1fr 1.65fr;
        gap: 14px;
        align-items: stretch;
      }

      @media (max-width: 960px) {
        .tables-grid {
          grid-template-columns: 1fr;
        }
      }

      .table-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }

      .table-card-head {
        padding: 15px 18px 12px;
      }

      .finance-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
      }

      .finance-table thead th {
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-brown, #8a4e15);
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.4px;
        text-transform: uppercase;
        padding: 10px 18px;
        border-top: 1px solid var(--tohfa-border, #e4e0d3);
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .finance-table tbody td {
        padding: 13px 18px;
        border-bottom: 1px solid var(--tohfa-divider, #f0eee4);
        font-size: 12px;
        color: var(--tohfa-ink, #1d2420);
        vertical-align: middle;
      }

      .finance-table tbody tr:last-child td {
        border-bottom: none;
      }

      .finance-table tbody tr:hover td {
        background: #fdfbf7;
      }

      .cell-strong {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .cell-muted {
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .cell-right {
        text-align: right;
        font-variant-numeric: tabular-nums;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 700;
        line-height: 1.25;
      }

      .status-pill.collected {
        background: var(--ok-bg, #e6f5ed);
        color: var(--ok, #1e8e5a);
      }

      .status-pill.pending {
        background: var(--warn-bg, #fdf3dc);
        color: var(--warn, #c98a02);
      }

      .status-pill.failed {
        background: var(--err-bg, #fdecec);
        color: var(--err, #b3261e);
      }

      /* ── Quick Actions Card (5x3 grid) ── */
      .quick-actions-grid {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 12px;
      }

      @media (max-width: 1120px) {
        .quick-actions-grid {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }

      @media (max-width: 640px) {
        .quick-actions-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .qa-tile {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 15px 12px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 8px;
        min-height: 76px;
        cursor: pointer;
        font-family: inherit;
        transition: border-color 0.15s ease, background-color 0.15s ease, transform 0.12s ease;
      }

      .qa-tile:hover {
        border-color: var(--tohfa-amber, #e48932);
        background: #fdfaf5;
        transform: translateY(-1px);
      }

      .qa-icon {
        font-size: 18px;
        color: var(--tohfa-amber, #e48932);
      }

      .qa-label {
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.3;
      }

      /* ── Subview Back Bar ── */
      .subview-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 14px;
        margin-bottom: 16px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .back-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 8px 14px;
        font-family: inherit;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .back-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        border-color: var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-brown, #8a4e15);
      }

      .back-btn .material-symbols-outlined {
        font-size: 17px;
      }

      /* ── Toast Feedback ── */
      .toast-banner {
        position: fixed;
        right: 24px;
        bottom: 24px;
        z-index: 200;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 11px 16px;
        background: var(--tohfa-ink, #1d2420);
        color: #ffffff;
        border-radius: 10px;
        font-size: 12.5px;
        font-weight: 600;
        box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
      }

      .toast-banner .material-symbols-outlined {
        font-size: 18px;
        color: var(--tohfa-amber, #e48932);
      }
    `,
  ],
  template: `
    <ng-container *ngIf="activeSubView() === 'dashboard'; else duesPayoutsTpl">
      <div class="finance-page">
        <!-- ── Header ── -->
        <div class="page-header">
          <div class="header-left">
            <div class="header-icon-badge" aria-hidden="true">
              <span class="material-symbols-outlined">account_balance</span>
            </div>
            <div>
              <h1 class="page-title">Accounts &amp; Finance</h1>
              <p class="page-subtitle">Financial overview and cashflow monitoring.</p>
            </div>
          </div>

          <div class="header-actions">
            <button
              *ngIf="fromDashboard()"
              type="button"
              class="back-btn"
              (click)="backToDashboard()"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dashboard</span>
            </button>

            <label class="range-select-wrap">
              <span class="material-symbols-outlined range-cal-icon" aria-hidden="true">calendar_today</span>
              <select
                class="range-select"
                aria-label="Select date range"
                [ngModel]="selectedRange()"
                (ngModelChange)="selectedRange.set($event)"
              >
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
                <option value="year">This Year</option>
              </select>
              <span class="material-symbols-outlined range-chevron" aria-hidden="true">expand_more</span>
            </label>

            <button type="button" class="export-btn" (click)="exportCsv()">
              <span class="material-symbols-outlined" aria-hidden="true">download</span>
              <span>Export</span>
            </button>
          </div>
        </div>

        <!-- ── 8 KPI Cards (2 rows of 4) ── -->
        <div class="kpi-grid">
          <div
            *ngFor="let kpi of currentData().kpis"
            class="kpi-card"
            [class.clickable]="!!kpi.actionId"
            [attr.role]="kpi.actionId ? 'button' : null"
            [attr.tabindex]="kpi.actionId ? 0 : null"
            (click)="kpi.actionId && handleQuickAction(kpi.actionId)"
            (keydown.enter)="kpi.actionId && handleQuickAction(kpi.actionId)"
          >
            <div class="kpi-chip" aria-hidden="true">
              <span class="material-symbols-outlined">{{ kpi.icon }}</span>
            </div>
            <div class="kpi-text">
              <span class="kpi-label">{{ kpi.label }}</span>
              <span class="kpi-value">{{ kpi.value }}</span>
            </div>
          </div>
        </div>

        <!-- ── Notice Banner ── -->
        <div class="info-banner" role="note">
          <span class="material-symbols-outlined" aria-hidden="true">info</span>
          <span>
            No profit figure is calculated: expenses can't simply be subtracted from sales until the formula is finance-owner approved.
          </span>
        </div>

        <!-- ── Charts Row: Cashflow & Payment Status ── -->
        <div class="charts-grid">
          <!-- Revenue, expense & purchase (daily) -->
          <div class="section-card">
            <h2 class="card-title">Revenue, expense &amp; purchase (daily)</h2>
            <div class="bars-list">
              <div class="bar-row" *ngFor="let item of currentData().cashflowBars">
                <span class="bar-label">{{ item.label }}</span>
                <div class="bar-track" aria-hidden="true">
                  <div
                    class="bar-fill"
                    [ngClass]="item.color"
                    [style.width.%]="item.percent"
                  ></div>
                </div>
                <span class="bar-value">{{ item.displayValue }}</span>
              </div>
            </div>
          </div>

          <!-- Payment status (statuses the records carry) -->
          <div class="section-card">
            <h2 class="card-title">Payment status (statuses the records carry)</h2>
            <div class="bars-list">
              <div class="bar-row" *ngFor="let item of currentData().paymentStatusBars">
                <span class="bar-label">{{ item.label }}</span>
                <div class="bar-track" aria-hidden="true">
                  <div
                    class="bar-fill"
                    [ngClass]="item.color"
                    [style.width.%]="item.percent"
                  ></div>
                </div>
                <span class="bar-value">{{ item.displayValue }}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- ── Tables Row: By warehouse & Recent transactions ── -->
        <div class="tables-grid">
          <!-- By warehouse -->
          <div class="table-card">
            <div class="table-card-head">
              <h2 class="card-title">By warehouse</h2>
            </div>
            <table class="finance-table">
              <thead>
                <tr>
                  <th>WAREHOUSE</th>
                  <th class="cell-right">AMOUNT</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let row of currentData().warehouses">
                  <td class="cell-strong">{{ row.warehouse }}</td>
                  <td class="cell-strong cell-right">{{ row.amount }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Recent transactions -->
          <div class="table-card">
            <div class="table-card-head">
              <h2 class="card-title">Recent transactions</h2>
            </div>
            <table class="finance-table">
              <thead>
                <tr>
                  <th>TRANSACTION</th>
                  <th>DETAILS</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let tx of currentData().transactions">
                  <td class="cell-strong">{{ tx.title }}</td>
                  <td class="cell-muted">{{ tx.details }}</td>
                  <td>
                    <span
                      class="status-pill"
                      [class.collected]="tx.status === 'Collected'"
                      [class.pending]="tx.status === 'Pending'"
                      [class.failed]="tx.status === 'Failed'"
                    >
                      {{ tx.status }}
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- ── Quick Actions Card ── -->
        <div class="section-card">
          <h2 class="card-title">Quick Actions</h2>
          <div class="quick-actions-grid">
            <button
              *ngFor="let qa of quickActions"
              type="button"
              class="qa-tile"
              (click)="handleQuickAction(qa.id)"
            >
              <span class="material-symbols-outlined qa-icon" aria-hidden="true">{{ qa.icon }}</span>
              <span class="qa-label">{{ qa.label }}</span>
            </button>
          </div>
        </div>
      </div>
    </ng-container>

    <!-- ── Subview: Existing Dues & Payouts Management ── -->
    <ng-template #duesPayoutsTpl>
      <div class="subview-bar">
        <button type="button" class="back-btn" (click)="activeSubView.set('dashboard')">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>Back to Accounts &amp; Finance</span>
        </button>
      </div>
      <tohfa-payouts></tohfa-payouts>
    </ng-template>

    <!-- ── Feedback Toast ── -->
    <div *ngIf="toastMessage()" class="toast-banner" role="status" aria-live="polite">
      <span class="material-symbols-outlined" aria-hidden="true">info</span>
      <span>{{ toastMessage() }}</span>
    </div>
  `,
})
export class AccountsFinanceDashboardComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  readonly fromDashboard = signal(false);

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      this.fromDashboard.set(params.get('from') === 'dashboard');
    });
  }

  backToDashboard(): void {
    void this.router.navigate(['/dashboard']);
  }

  readonly selectedRange = signal<DateRangePreset>('30d');
  readonly activeSubView = signal<'dashboard' | 'dues-payouts'>('dashboard');
  readonly toastMessage = signal<string | null>(null);
  readonly quickActions = QUICK_ACTIONS;

  readonly currentData = computed(() => PERIOD_DATA[this.selectedRange()]);

  handleQuickAction(actionId: string): void {
    switch (actionId) {
      case 'purchase-sales':
        void this.router.navigate(['/purchases']);
        return;
      case 'dues-payouts':
        void this.router.navigate(['/payouts/dues']);
        return;
      case 'payout-transactions':
        void this.router.navigate(['/payouts/transactions']);
        return;
      case 'profit-loss':
        void this.router.navigate(['/finance/pnl']);
        return;
      case 'sales-income':
        void this.router.navigate(['/finance/sales-income']);
        return;
      case 'review-returns':
        void this.router.navigate(['/finance/returns']);
        return;
      case 'payout-batches':
        void this.router.navigate(['/payouts/batches']);
        return;
      case 'payment-method':
        void this.router.navigate(['/payments/methods']);
        return;
      case 'revenue-expenses':
        void this.router.navigate(['/finance/revenue']);
        return;
      case 'expenses':
        void this.router.navigate(['/finance/expenses']);
        return;
      case 'add-expense':
        void this.router.navigate(['/finance/expenses/new']);
        return;
      case 'customer-wallet':
        void this.router.navigate(['/wallet/customers']);
        return;
      case 'invoices':
      case 'invoice-billing':
        void this.router.navigate(['/finance/invoices']);
        return;
      case 'report-export':
        this.exportCsv();
        return;
      default: {
        const match = QUICK_ACTIONS.find((a) => a.id === actionId);
        const label = match ? match.label : actionId;
        this.showToast(`${label} view is ready to be wired when its route is added.`);
      }
    }
  }

  exportCsv(): void {
    const data = this.currentData();
    const lines: string[] = [
      'Section,Label,Details,Value',
      ...data.kpis.map((k) => `"KPI","${k.label}","","${k.value}"`),
      ...data.warehouses.map((w) => `"Warehouse","${w.warehouse}","","${w.amount}"`),
      ...data.transactions.map((t) => `"Transaction","${t.title}","${t.details}","${t.status}"`),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `accounts-finance-${this.selectedRange()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast(`Exported Accounts & Finance (${this.selectedRange()}) CSV.`);
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toastMessage.set(null);
    }, 3200);
  }
}
