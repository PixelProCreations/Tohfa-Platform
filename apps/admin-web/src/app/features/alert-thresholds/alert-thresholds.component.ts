import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostListener, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import {
  AlertThresholdModalComponent,
  type AlertThresholdInitialData,
  type AlertThresholdSavedEvent,
} from '../dashboard/alert-threshold-modal.component';

export interface TierThresholdItem {
  id: string;
  alertName: string;
  category: string;
  scoreRange: string;
  effectiveDate: string;
  reason: string;
  condition: string;
  thresholdValue: number;
  thresholdUnit: string;
  appliesTo: 'all' | 'specific';
  warehouseName: string;
  recipients: readonly string[];
  status: 'Active' | 'Inactive';
  lastUpdatedBy: string;
  lastUpdatedAt: string;
}

@Component({
  selector: 'tohfa-alert-thresholds',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AlertThresholdModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink, #1D2420);
        padding-bottom: 12px;
      }

      * {
        box-sizing: border-box;
      }

      /* Breadcrumbs */
      .breadcrumb-bar {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11px;
        font-weight: var(--fw-semi, 600);
        margin-bottom: 12px;
      }

      .bc-link {
        color: var(--tohfa-slate, #5C6B63);
        text-decoration: none;
      }

      .bc-link:hover {
        color: var(--tohfa-amber, #E48932);
      }

      .bc-sep {
        color: var(--tohfa-muted, #9AA294);
      }

      .bc-orange {
        color: var(--tohfa-amber, #E48932);
        font-weight: var(--fw-bold, 700);
      }

      .bc-current {
        color: var(--tohfa-ink, #1D2420);
        font-weight: var(--fw-bold, 700);
      }

      /* Page Header */
      .page-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        margin-bottom: 24px;
      }

      .page-title {
        font-size: 22px;
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 4px;
        line-height: 1.2;
      }

      .page-subtitle {
        font-size: 12px;
        font-weight: var(--fw-medium, 500);
        color: var(--tohfa-slate, #5C6B63);
        margin: 0;
      }

      .btn-add-tier {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: var(--tohfa-amber, #E48932);
        color: #ffffff;
        border: none;
        border-radius: var(--r-tab, 9px);
        padding: 10px 18px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12.5px;
        font-weight: var(--fw-bold, 700);
        cursor: pointer;
        transition: background 0.15s ease, transform 0.1s ease;
        box-shadow: 0 4px 12px rgba(228, 137, 50, 0.25);
      }

      .btn-add-tier:hover {
        background: var(--tohfa-amber-hover, #C97420);
      }

      .btn-add-tier:active {
        transform: scale(0.98);
      }

      /* KPI Stat Cards */
      .kpi-row {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
        margin-bottom: 20px;
      }

      .stat-card {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 16px;
      }

      .stat-icon-wrap {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: var(--tohfa-amber-tint, #FBEEDE);
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--tohfa-amber, #E48932);
        flex-shrink: 0;
      }

      .stat-val {
        font-size: 22px;
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.1;
      }

      .stat-label {
        font-size: 12px;
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate, #5C6B63);
        margin-top: 3px;
      }

      /* Filter Bar */
      .filter-bar {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 12px 16px;
        display: flex;
        align-items: center;
        gap: 14px;
        margin-bottom: 18px;
      }

      .search-box {
        flex: 1;
        position: relative;
        display: flex;
        align-items: center;
      }

      .search-icon {
        position: absolute;
        left: 12px;
        pointer-events: none;
      }

      .search-input {
        width: 100%;
        background: var(--tohfa-page, #F7F5EE);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-tab, 9px);
        padding: 9px 12px 9px 38px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
        outline: none;
        transition: border-color 0.15s ease, background 0.15s ease;
      }

      .search-input:focus {
        border-color: var(--tohfa-amber, #E48932);
        background: #FFFFFF;
      }

      .filter-dropdown {
        display: flex;
        align-items: center;
        gap: 8px;
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-tab, 9px);
        padding: 4px 10px;
      }

      .filter-dropdown-label {
        font-size: 11px;
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate, #5C6B63);
      }

      .filter-dropdown-select {
        border: none;
        background: transparent;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-ink, #1D2420);
        outline: none;
        cursor: pointer;
      }

      .btn-reset {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-amber, #E48932);
        border-radius: var(--r-tab, 9px);
        padding: 8px 14px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-amber, #E48932);
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .btn-reset:hover {
        background: var(--tohfa-amber-tint, #FBEEDE);
      }

      /* Table Container */
      .table-card {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        overflow: visible;
      }

      .threshold-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12px;
        text-align: left;
      }

      .threshold-table thead th:first-child {
        border-top-left-radius: var(--r-card, 14px);
      }

      .threshold-table thead th:last-child {
        border-top-right-radius: var(--r-card, 14px);
      }

      .threshold-table thead th {
        background: var(--tohfa-surface, #FFFFFF);
        padding: 14px 18px;
        font-size: 10.5px;
        font-weight: var(--fw-xbold, 800);
        letter-spacing: 0.5px;
        text-transform: uppercase;
        color: var(--tohfa-slate, #5C6B63);
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
      }

      .threshold-table tbody tr {
        border-bottom: 1px solid #F0ECE1;
        transition: background 0.12s ease;
      }

      .threshold-table tbody tr:hover {
        background: #FAF8F2;
      }

      .threshold-table tbody tr:last-child {
        border-bottom: none;
      }

      .threshold-table tbody td {
        padding: 16px 18px;
        vertical-align: middle;
        color: var(--tohfa-ink, #1D2420);
      }

      .cell-category {
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-ink, #1D2420);
        font-size: 12.5px;
      }

      .cell-score {
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-ink, #1D2420);
      }

      .cell-date {
        color: var(--tohfa-ink, #1D2420);
      }

      .cell-reason {
        color: var(--tohfa-slate, #5C6B63);
      }

      .cell-updated-by {
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-ink, #1D2420);
      }

      .cell-updated-at {
        font-size: 11px;
        color: var(--tohfa-muted, #9AA294);
        margin-top: 2px;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: var(--fw-bold, 700);
      }

      .status-pill.active {
        background: var(--ok-bg, #E6F5ED);
        color: var(--ok, #1E8E5A);
      }

      .status-pill.inactive {
        background: #F4F3ED;
        color: var(--tohfa-muted, #9AA294);
      }

      .actions-cell {
        display: flex;
        align-items: center;
        gap: 12px;
        position: relative;
      }

      .dots-menu-wrap {
        position: relative;
        display: inline-flex;
        align-items: center;
      }

      .dots-dropdown {
        position: absolute;
        right: 0;
        top: calc(100% + 6px);
        min-width: 210px;
        background: #FFFFFF;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 12px;
        box-shadow: 0 12px 32px rgba(29, 36, 32, 0.14);
        padding: 6px;
        z-index: 900;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .dots-dropdown.open-up {
        top: auto;
        bottom: calc(100% + 6px);
      }

      .dots-menu-item {
        display: flex;
        align-items: center;
        gap: 10px;
        width: 100%;
        padding: 9px 12px;
        border: none;
        background: transparent;
        border-radius: 8px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-ink, #1D2420);
        text-align: left;
        cursor: pointer;
        transition: background 0.12s ease, color 0.12s ease;
      }

      .dots-menu-item:hover {
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
      }

      .dots-menu-item.danger {
        color: #9C2525;
      }

      .dots-menu-item.danger:hover {
        background: #FDF2F2;
        color: #B3261E;
      }

      .dots-menu-item.activate {
        color: #1E8E5A;
      }

      .dots-menu-item.activate:hover {
        background: #E6F5ED;
        color: #146B43;
      }

      .dots-menu-divider {
        height: 1px;
        background: #EDE9DF;
        margin: 4px 6px;
      }

      /* View Details Modal */
      .detail-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(18, 24, 20, 0.45);
        backdrop-filter: blur(3px);
        z-index: 1050;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }

      .detail-dialog {
        background: #FFFFFF;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 18px;
        max-width: 520px;
        width: 100%;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.18);
        overflow: hidden;
      }

      .detail-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 18px 22px;
        background: #FCF4EA;
        border-bottom: 1px solid #F0DFC8;
      }

      .detail-title {
        font-size: 16px;
        font-weight: 800;
        color: var(--tohfa-ink, #1D2420);
        margin: 0;
      }

      .detail-close {
        background: transparent;
        border: none;
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
        padding: 4px;
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .detail-close:hover {
        background: rgba(0, 0, 0, 0.06);
      }

      .detail-body {
        padding: 18px 22px;
        display: flex;
        flex-direction: column;
      }

      .detail-kv-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        padding: 10px 0;
        border-bottom: 1px solid #F3F0E7;
        font-size: 12px;
      }

      .detail-kv-row:last-child {
        border-bottom: none;
      }

      .detail-kv-key {
        color: var(--tohfa-slate, #5C6B63);
        font-weight: 600;
      }

      .detail-kv-val {
        color: var(--tohfa-ink, #1D2420);
        font-weight: 700;
        text-align: right;
      }

      .detail-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        padding: 14px 22px;
        border-top: 1px solid var(--tohfa-border, #E4E0D3);
        background: #FAF8F2;
      }

      .btn-detail-close {
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #FFFFFF;
        color: var(--tohfa-ink, #1D2420);
        border-radius: 9px;
        padding: 8px 16px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-detail-edit {
        border: none;
        background: var(--tohfa-amber, #E48932);
        color: #FFFFFF;
        border-radius: 9px;
        padding: 8px 18px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-detail-danger {
        border: none;
        background: #B3261E;
        color: #FFFFFF;
        border-radius: 9px;
        padding: 8px 18px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-detail-danger:hover {
        background: #961F18;
      }

      .btn-detail-activate {
        border: none;
        background: #1E8E5A;
        color: #FFFFFF;
        border-radius: 9px;
        padding: 8px 18px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }

      .btn-detail-activate:hover {
        background: #18754A;
      }

      .confirm-notice {
        margin-top: 12px;
        padding: 10px 12px;
        border-radius: 9px;
        font-size: 12px;
        line-height: 1.45;
        font-weight: 500;
      }

      .confirm-notice.warn {
        background: #FDF2F2;
        border: 1px solid #F5C2C0;
        color: #8C1D18;
      }

      .confirm-notice.ok {
        background: #E6F5ED;
        border: 1px solid #BFE4CF;
        color: #165B3A;
      }

      .readonly-pill {
        display: inline-flex;
        align-items: center;
        padding: 6px 12px;
        border-radius: 999px;
        background: #F3EFE3;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        color: var(--tohfa-slate, #5C6B63);
        font-size: 11px;
        font-weight: 700;
      }

      .btn-edit {
        background: transparent;
        border: none;
        color: var(--tohfa-amber, #E48932);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-bold, 700);
        cursor: pointer;
        padding: 0;
      }

      .btn-edit:hover {
        text-decoration: underline;
      }

      .btn-dots {
        background: transparent;
        border: none;
        color: var(--tohfa-muted, #9AA294);
        cursor: pointer;
        padding: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: 4px;
      }

      .btn-dots:hover {
        background: #EAE6DB;
        color: var(--tohfa-ink, #1D2420);
      }

      /* Table Pagination Footer */
      .table-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 20px;
        border-top: 1px solid var(--tohfa-border, #E4E0D3);
        background: var(--tohfa-surface, #FFFFFF);
        border-bottom-left-radius: var(--r-card, 14px);
        border-bottom-right-radius: var(--r-card, 14px);
      }

      .footer-info {
        font-size: 11.5px;
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate, #5C6B63);
      }

      .pagination-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .page-btn {
        min-width: 28px;
        height: 28px;
        padding: 0 6px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: var(--tohfa-surface, #FFFFFF);
        border-radius: 6px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 11.5px;
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-slate, #5C6B63);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .page-btn:hover {
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-amber, #E48932);
      }

      .page-btn.active {
        background: #FBEEDE;
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-amber, #E48932);
      }

      .page-ellipsis {
        font-size: 12px;
        color: var(--tohfa-muted, #9AA294);
        padding: 0 4px;
      }

      /* Toast notification */
      .toast-msg {
        position: fixed;
        bottom: 28px;
        right: 28px;
        background: #1D2420;
        color: #ffffff;
        padding: 12px 20px;
        border-radius: 10px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 12.5px;
        font-weight: var(--fw-semi, 600);
        z-index: 2000;
        animation: toastSlideUp 0.25s ease-out;
      }

      @keyframes toastSlideUp {
        from {
          opacity: 0;
          transform: translateY(12px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
    `,
  ],
  template: `
    <!-- Page Header -->
    <div class="page-header">
      <div>
        <h1 class="page-title">Alert Thresholds</h1>
        <p class="page-subtitle">Manage threshold rules and eligibility ranges</p>
      </div>

      <div style="display: flex; align-items: center; gap: 10px;">
        <a
          *ngIf="fromDashboard"
          routerLink="/dashboard"
          style="display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px; border: 1px solid #E4E0D3; background: #ffffff; color: #1D2420; font-size: 12px; font-weight: 600; text-decoration: none;"
        >
          ← Back to Dashboard
        </a>
        <span *ngIf="!canConfigure()" class="readonly-pill">View-Only Access</span>
        <button *ngIf="canConfigure()" type="button" class="btn-add-tier" (click)="openAddTier()">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line x1="12" y1="5" x2="12" y2="19"></line>
            <line x1="5" y1="12" x2="19" y2="12"></line>
          </svg>
          <span>Add Tier</span>
        </button>
      </div>
    </div>

    <!-- 3 Stat Cards Row -->
    <div class="kpi-row">
      <div class="stat-card">
        <div class="stat-icon-wrap">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="4" x2="20" y1="6" y2="6"></line>
            <line x1="4" x2="20" y1="12" y2="12"></line>
            <line x1="4" x2="20" y1="18" y2="18"></line>
          </svg>
        </div>
        <div>
          <div class="stat-val">{{ tiers().length }}</div>
          <div class="stat-label">Total Thresholds</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon-wrap">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="12 2 2 7 12 12 22 7 12 2"></polygon>
            <polyline points="2 17 12 22 22 17"></polyline>
            <polyline points="2 12 12 17 22 12"></polyline>
          </svg>
        </div>
        <div>
          <div class="stat-val">{{ activeTiersCount() }}</div>
          <div class="stat-label">Active Tiers</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon-wrap">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
          </svg>
        </div>
        <div>
          <div class="stat-val">{{ inactiveTiersCount() }}</div>
          <div class="stat-label">Inactive Tiers</div>
        </div>
      </div>
    </div>

    <!-- Filter & Search Bar -->
    <div class="filter-bar">
      <div class="search-box">
        <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input
          type="text"
          class="search-input"
          placeholder="Search threshold or reason..."
          [ngModel]="searchQuery()"
          (ngModelChange)="searchQuery.set($event)"
        />
      </div>

      <div class="filter-dropdown">
        <span class="filter-dropdown-label">Status</span>
        <select
          class="filter-dropdown-select"
          [ngModel]="selectedStatus()"
          (ngModelChange)="selectedStatus.set($event)"
        >
          <option value="All">All</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
        </select>
      </div>

      <div class="filter-dropdown">
        <span class="filter-dropdown-label">Category</span>
        <select
          class="filter-dropdown-select"
          [ngModel]="selectedCategory()"
          (ngModelChange)="selectedCategory.set($event)"
        >
          <option value="All">All</option>
          <option *ngFor="let cat of categoryOptions()" [value]="cat">{{ cat }}</option>
        </select>
      </div>

      <button type="button" class="btn-reset" (click)="resetFilters()">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
          <path d="M3 3v5h5"></path>
        </svg>
        <span>Reset</span>
      </button>
    </div>

    <!-- Table Card -->
    <div class="table-card">
      <table class="threshold-table">
        <thead>
          <tr>
            <th>Threshold / Category</th>
            <th>Score Range</th>
            <th>Effective Date</th>
            <th>Reason</th>
            <th>Status</th>
            <th>Last Updated</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let row of filteredTiers(); let i = index">
            <td class="cell-category">{{ row.category }}</td>
            <td class="cell-score">{{ row.scoreRange }}</td>
            <td class="cell-date">{{ row.effectiveDate }}</td>
            <td class="cell-reason">{{ row.reason }}</td>
            <td>
              <span class="status-pill" [class.active]="row.status === 'Active'" [class.inactive]="row.status === 'Inactive'">
                {{ row.status }}
              </span>
            </td>
            <td>
              <div class="cell-updated-by">{{ row.lastUpdatedBy }}</div>
              <div class="cell-updated-at">{{ row.lastUpdatedAt }}</div>
            </td>
            <td>
              <div class="actions-cell">
                <button
                  *ngIf="canConfigure(); else viewOnlyBtn"
                  type="button"
                  class="btn-edit"
                  (click)="openEditTier(row)"
                >
                  Edit
                </button>
                <ng-template #viewOnlyBtn>
                  <button type="button" class="btn-edit" (click)="viewTierDetails(row)">View</button>
                </ng-template>
                <div class="dots-menu-wrap">
                  <button
                    type="button"
                    class="btn-dots"
                    aria-label="More options"
                    (click)="toggleRowMenu(row.id, $event)"
                  >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                      <circle cx="12" cy="5" r="2"></circle>
                      <circle cx="12" cy="12" r="2"></circle>
                      <circle cx="12" cy="19" r="2"></circle>
                    </svg>
                  </button>

                  @if (openMenuRowId() === row.id) {
                    <div
                      class="dots-dropdown"
                      [class.open-up]="filteredTiers().length > 2 && i >= filteredTiers().length - 2"
                      (click)="$event.stopPropagation()"
                    >
                      <button type="button" class="dots-menu-item" (click)="viewTierDetails(row)">
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <circle cx="12" cy="12" r="9"></circle>
                          <circle cx="12" cy="12" r="3" fill="currentColor"></circle>
                        </svg>
                        <span>View Details</span>
                      </button>

                      @if (canConfigure()) {
                        <button type="button" class="dots-menu-item" (click)="openEditTier(row)">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M12 20h9"></path>
                            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"></path>
                          </svg>
                          <span>Edit Threshold</span>
                        </button>

                        <button type="button" class="dots-menu-item" (click)="duplicateTier(row)">
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <rect width="14" height="14" x="8" y="8" rx="2" ry="2"></rect>
                            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"></path>
                          </svg>
                          <span>Duplicate Threshold</span>
                        </button>

                        <div class="dots-menu-divider"></div>

                        <button
                          type="button"
                          class="dots-menu-item"
                          [class.danger]="row.status === 'Active'"
                          [class.activate]="row.status === 'Inactive'"
                          (click)="promptToggleStatus(row)"
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            @if (row.status === 'Active') {
                              <line x1="4.93" y1="4.93" x2="19.07" y2="19.07"></line>
                            } @else {
                              <polyline points="9 12 11 14 15 10"></polyline>
                            }
                          </svg>
                          <span>{{ row.status === 'Active' ? 'Deactivate Threshold' : 'Activate Threshold' }}</span>
                        </button>
                      }
                    </div>
                  }
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>

      <!-- Pagination Footer -->
      <div class="table-footer">
        <span class="footer-info">
          Showing {{ filteredTiers().length === 0 ? 0 : 1 }}–{{ filteredTiers().length }} of {{ tiers().length }} thresholds
        </span>
        <div class="pagination-row">
          <button type="button" class="page-btn active">1</button>
        </div>
      </div>
    </div>

    <!-- Common Activate / Deactivate Confirmation Popup -->
    @if (statusConfirmTier(); as target) {
      <div class="detail-backdrop" (click)="statusConfirmTier.set(null)">
        <div class="detail-dialog" (click)="$event.stopPropagation()">
          <div class="detail-header">
            <h3 class="detail-title">
              {{ target.status === 'Active' ? 'Deactivate Alert Threshold' : 'Activate Alert Threshold' }}
            </h3>
            <button type="button" class="detail-close" aria-label="Close" (click)="statusConfirmTier.set(null)">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <line x1="18" x2="6" y1="6" y2="18"></line>
                <line x1="6" x2="18" y1="6" y2="18"></line>
              </svg>
            </button>
          </div>
          <div class="detail-body">
            <div class="detail-kv-row">
              <span class="detail-kv-key">Alert Name</span>
              <span class="detail-kv-val">{{ target.alertName }}</span>
            </div>
            <div class="detail-kv-row">
              <span class="detail-kv-key">Category</span>
              <span class="detail-kv-val">{{ target.category }}</span>
            </div>
            <div class="detail-kv-row">
              <span class="detail-kv-key">Threshold Rule</span>
              <span class="detail-kv-val">{{ target.condition }} {{ target.thresholdValue }} {{ target.thresholdUnit }}</span>
            </div>
            <div class="detail-kv-row">
              <span class="detail-kv-key">Current Status</span>
              <span class="status-pill" [class.active]="target.status === 'Active'" [class.inactive]="target.status === 'Inactive'">
                {{ target.status }}
              </span>
            </div>

            <div class="confirm-notice" [class.warn]="target.status === 'Active'" [class.ok]="target.status === 'Inactive'">
              {{
                target.status === 'Active'
                  ? 'Deactivating this threshold pauses automated alerts for this rule until reactivated. Existing records are preserved.'
                  : 'Activating this threshold immediately resumes automated monitoring and alert notifications for matching conditions.'
              }}
            </div>
          </div>
          <div class="detail-footer">
            <button type="button" class="btn-detail-close" (click)="statusConfirmTier.set(null)">Cancel</button>
            <button
              type="button"
              [class.btn-detail-danger]="target.status === 'Active'"
              [class.btn-detail-activate]="target.status === 'Inactive'"
              (click)="confirmToggleTierStatus()"
            >
              {{ target.status === 'Active' ? 'Deactivate Threshold' : 'Activate Threshold' }}
            </button>
          </div>
        </div>
      </div>
    }

    <!-- Unified Add / Edit / View Modal -->
    <tohfa-alert-threshold-modal
      *ngIf="thresholdModalOpen()"
      [mode]="modalMode()"
      [canEdit]="canConfigure()"
      [initialTier]="modalInitialTier()"
      (close)="closeModal()"
      (editRequested)="switchViewToEdit()"
      (saved)="onTierSaved($event)"
    />

    <!-- Toast Notification -->
    <div class="toast-msg" *ngIf="toastMessage()">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8ED18C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      <span>{{ toastMessage() }}</span>
    </div>
  `,
})
export class AlertThresholdsComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly rbac = inject(RbacService);
  readonly fromDashboard = this.route.snapshot.queryParamMap.get('from') === 'dashboard';
  readonly canConfigure = computed(() => {
    this.rbac.activeRoles();
    return (
      this.rbac.canMutate('alert.threshold.configure') ||
      this.rbac.canMutate('audit.tier.configure_thresholds')
    );
  });

  readonly thresholdModalOpen = signal(false);
  readonly modalMode = signal<'add' | 'edit' | 'view'>('add');
  readonly modalInitialTier = signal<AlertThresholdInitialData | null>(null);
  readonly statusConfirmTier = signal<TierThresholdItem | null>(null);
  readonly openMenuRowId = signal<string | null>(null);
  readonly searchQuery = signal('');
  readonly selectedStatus = signal('All');
  readonly selectedCategory = signal('All');
  readonly toastMessage = signal<string | null>(null);

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.openMenuRowId() !== null) {
      this.openMenuRowId.set(null);
    }
  }

  readonly tiers = signal<readonly TierThresholdItem[]>([
    {
      id: '1',
      alertName: 'Audit Compliance Threshold',
      category: 'Audit',
      scoreRange: '64 — 92',
      effectiveDate: '15 Oct 2026',
      reason: 'Good for farmer',
      condition: 'Stock is less than or equal to',
      thresholdValue: 64,
      thresholdUnit: 'Score',
      appliesTo: 'all',
      warehouseName: 'Ooty Main Warehouse',
      recipients: ['tohfa_admins', 'farmer_admins'],
      status: 'Active',
      lastUpdatedBy: 'Demo Super Admin',
      lastUpdatedAt: '14 Oct 2026, 10:00',
    },
    {
      id: '2',
      alertName: 'Soil Test Quality Threshold',
      category: 'Soil Test',
      scoreRange: '60 — 90',
      effectiveDate: '15 Oct 2026',
      reason: 'Soil quality assessment',
      condition: 'Stock is less than or equal to',
      thresholdValue: 60,
      thresholdUnit: 'Score',
      appliesTo: 'all',
      warehouseName: 'Ooty Main Warehouse',
      recipients: ['tohfa_admins', 'farmer_admins'],
      status: 'Active',
      lastUpdatedBy: 'Demo Super Admin',
      lastUpdatedAt: '14 Oct 2026, 10:00',
    },
    {
      id: '3',
      alertName: 'FMB Verification Threshold',
      category: 'FMB Verification',
      scoreRange: '65 — 95',
      effectiveDate: '15 Oct 2026',
      reason: 'Land verification',
      condition: 'Stock is less than or equal to',
      thresholdValue: 65,
      thresholdUnit: 'Score',
      appliesTo: 'specific',
      warehouseName: 'Coonoor Sub Warehouse',
      recipients: ['tohfa_admins'],
      status: 'Active',
      lastUpdatedBy: 'Demo Super Admin',
      lastUpdatedAt: '14 Oct 2026, 10:00',
    },
    {
      id: '4',
      alertName: 'KYC Verification Threshold',
      category: 'KYC Verification',
      scoreRange: '70 — 100',
      effectiveDate: '15 Oct 2026',
      reason: 'Farmer document verification',
      condition: 'Stock is less than or equal to',
      thresholdValue: 70,
      thresholdUnit: 'Score',
      appliesTo: 'all',
      warehouseName: 'Ooty Main Warehouse',
      recipients: ['tohfa_admins', 'farmer_admins'],
      status: 'Active',
      lastUpdatedBy: 'Demo Super Admin',
      lastUpdatedAt: '14 Oct 2026, 10:00',
    },
    {
      id: '5',
      alertName: 'Farmer Rating Minimum Threshold',
      category: 'Farmer Rating',
      scoreRange: '50 — 85',
      effectiveDate: '15 Oct 2026',
      reason: 'Farmer performance evaluation',
      condition: 'Stock is less than or equal to',
      thresholdValue: 50,
      thresholdUnit: 'Score',
      appliesTo: 'all',
      warehouseName: 'Ooty Main Warehouse',
      recipients: ['tohfa_admins', 'farmer'],
      status: 'Active',
      lastUpdatedBy: 'Demo Super Admin',
      lastUpdatedAt: '14 Oct 2026, 10:00',
    },
  ]);

  readonly activeTiersCount = computed(() =>
    this.tiers().filter((item) => item.status === 'Active').length,
  );

  readonly inactiveTiersCount = computed(() =>
    this.tiers().filter((item) => item.status === 'Inactive').length,
  );

  readonly categoryOptions = computed(() => {
    const seen = new Set<string>(['Audit', 'Soil Test', 'FMB Verification', 'KYC Verification', 'Farmer Rating']);
    for (const item of this.tiers()) {
      seen.add(item.category);
    }
    return Array.from(seen);
  });

  filteredTiers(): readonly TierThresholdItem[] {
    const q = this.searchQuery().toLowerCase().trim();
    const st = this.selectedStatus();
    const cat = this.selectedCategory();

    return this.tiers().filter((item) => {
      if (st !== 'All' && item.status !== st) return false;
      if (cat !== 'All' && item.category !== cat) return false;
      if (q) {
        const matchCat = item.category.toLowerCase().includes(q);
        const matchReason = item.reason.toLowerCase().includes(q);
        const matchScore = item.scoreRange.toLowerCase().includes(q);
        return matchCat || matchReason || matchScore;
      }
      return true;
    });
  }

  private toModalData(row: TierThresholdItem): AlertThresholdInitialData {
    return {
      id: row.id,
      alertName: row.alertName,
      description: row.reason,
      category: row.category,
      condition: row.condition,
      thresholdValue: row.thresholdValue,
      thresholdUnit: row.thresholdUnit,
      appliesTo: row.appliesTo,
      warehouseName: row.warehouseName,
      recipients: row.recipients,
      effectiveDate: row.effectiveDate,
      lastUpdatedBy: row.lastUpdatedBy,
      lastUpdatedAt: row.lastUpdatedAt,
      isActive: row.status === 'Active',
    };
  }

  openAddTier(): void {
    if (!this.canConfigure()) return;
    this.openMenuRowId.set(null);
    this.modalMode.set('add');
    this.modalInitialTier.set(null);
    this.thresholdModalOpen.set(true);
  }

  openEditTier(row: TierThresholdItem): void {
    if (!this.canConfigure()) {
      this.viewTierDetails(row);
      return;
    }
    this.openMenuRowId.set(null);
    this.modalMode.set('edit');
    this.modalInitialTier.set(this.toModalData(row));
    this.thresholdModalOpen.set(true);
  }

  toggleRowMenu(rowId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.openMenuRowId.update((current) => (current === rowId ? null : rowId));
  }

  viewTierDetails(row: TierThresholdItem): void {
    this.openMenuRowId.set(null);
    this.modalMode.set('view');
    this.modalInitialTier.set(this.toModalData(row));
    this.thresholdModalOpen.set(true);
  }

  switchViewToEdit(): void {
    if (!this.canConfigure()) return;
    this.modalMode.set('edit');
  }

  duplicateTier(row: TierThresholdItem): void {
    if (!this.canConfigure()) return;
    this.openMenuRowId.set(null);
    const clone: TierThresholdItem = {
      ...row,
      id: String(Date.now()),
      alertName: row.alertName.endsWith('(Copy)') ? row.alertName : `${row.alertName} (Copy)`,
      reason: row.reason.endsWith('(Copy)') ? row.reason : `${row.reason} (Copy)`,
      lastUpdatedBy: 'Super Admin',
      lastUpdatedAt: 'Just now',
    };
    this.tiers.update((items) => {
      const idx = items.findIndex((item) => item.id === row.id);
      if (idx === -1) return [clone, ...items];
      const next = [...items];
      next.splice(idx + 1, 0, clone);
      return next;
    });
    this.showToast(`Duplicated "${row.alertName}" threshold`);
  }

  closeModal(): void {
    this.thresholdModalOpen.set(false);
    this.modalInitialTier.set(null);
  }

  promptToggleStatus(row: TierThresholdItem): void {
    if (!this.canConfigure()) return;
    this.openMenuRowId.set(null);
    this.statusConfirmTier.set(row);
  }

  confirmToggleTierStatus(): void {
    const row = this.statusConfirmTier();
    if (!row || !this.canConfigure()) return;
    const nextStatus = row.status === 'Active' ? 'Inactive' : 'Active';
    this.tiers.update((items) =>
      items.map((item) =>
        item.id === row.id
          ? { ...item, status: nextStatus, lastUpdatedBy: 'Super Admin', lastUpdatedAt: 'Just now' }
          : item,
      ),
    );
    this.statusConfirmTier.set(null);
    this.showToast(`${row.alertName} ${nextStatus === 'Active' ? 'activated' : 'deactivated'}`);
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.selectedStatus.set('All');
    this.selectedCategory.set('All');
  }

  onTierSaved(event: AlertThresholdSavedEvent): void {
    if (!this.canConfigure()) return;
    const rangeLabel = `<= ${event.thresholdValue} ${event.thresholdUnit}`;
    const nextStatus: 'Active' | 'Inactive' = event.isActive ? 'Active' : 'Inactive';
    if (event.id) {
      this.tiers.update((items) =>
        items.map((item) =>
          item.id === event.id
            ? {
                ...item,
                alertName: event.alertName,
                category: event.category,
                scoreRange: rangeLabel,
                reason: event.description,
                condition: event.condition,
                thresholdValue: event.thresholdValue,
                thresholdUnit: event.thresholdUnit,
                appliesTo: event.appliesTo,
                warehouseName: event.warehouseName,
                recipients: [...event.recipients],
                status: nextStatus,
                lastUpdatedBy: 'Super Admin',
                lastUpdatedAt: 'Just now',
              }
            : item,
        ),
      );
      this.showToast(`${event.alertName} updated`);
      return;
    }

    const newItem: TierThresholdItem = {
      id: String(Date.now()),
      alertName: event.alertName,
      category: event.category,
      scoreRange: rangeLabel,
      effectiveDate: '15 Oct 2026',
      reason: event.description,
      condition: event.condition,
      thresholdValue: event.thresholdValue,
      thresholdUnit: event.thresholdUnit,
      appliesTo: event.appliesTo,
      warehouseName: event.warehouseName,
      recipients: [...event.recipients],
      status: nextStatus,
      lastUpdatedBy: 'Super Admin',
      lastUpdatedAt: 'Just now',
    };
    this.tiers.update((items) => [newItem, ...items]);
    this.showToast(`${event.alertName} added to Alert Thresholds`);
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 3000);
  }
}
