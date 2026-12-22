import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, HostListener, type OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  MarketControlModalComponent,
  type MarketModalMode,
  type MarketScheduleSavedEvent,
} from './market-control-modal.component';
import { WorkQueueModalComponent } from './work-queue-modal.component';

interface KpiItem {
  label: string;
  value: string;
  sub: string;
  subType: 'ok' | 'warn' | 'err' | 'neutral';
  iconType: 'ok' | 'warn' | 'err' | 'info' | 'neutral';
  icon: string;
  link: string;
  queryParams?: Record<string, string | number>;
}

interface ApprovalItem {
  id: string;
  title: string;
  source: string;
  wait: string;
  waitType: 'amber' | 'blue' | 'tint' | 'red';
  icon: string;
}

interface ZoneHealthItem {
  zone: string;
  farmers: number;
  status: string;
  statusType: 'ok' | 'warn' | 'neutral';
}

interface ActivityItem {
  lead: string;
  detail?: string;
  meta: string;
  badge?: string;
  badgeType?: 'ok' | 'info' | 'warn' | 'err';
  dotColor: string;
}

interface ScheduleItem {
  name: string;
  time: string;
  type: 'open' | 'close';
  status: string;
}

interface QuickAction {
  label: string;
  icon: string;
  link?: string;
  queryParams?: Record<string, string | number>;
  action?: 'workQueue';
}

interface CalendarDayCell {
  iso: string;
  day: number;
  inCurrentMonth: boolean;
}

@Component({
  selector: 'tohfa-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, WorkQueueModalComponent, MarketControlModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink, #1D2420);
      }

      * {
        box-sizing: border-box;
      }

      /* Page Header */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 14px;
      }

      .page-header-title {
        font-size: 18px;
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
        margin: 0;
        line-height: 1.25;
      }

      .date-menu-wrap {
        position: relative;
      }

      .date-dropdown {
        position: absolute;
        top: calc(100% + 8px);
        right: 0;
        width: 470px;
        max-width: calc(100vw - 32px);
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 14px;
        box-shadow: 0 16px 36px rgba(29, 36, 32, 0.14);
        padding: 14px;
        z-index: 60;
      }

      .cal-popover-grid {
        display: grid;
        grid-template-columns: 152px 1fr;
        gap: 14px;
      }

      .cal-presets {
        display: flex;
        flex-direction: column;
        gap: 4px;
        border-right: 1px solid var(--tohfa-border, #E4E0D3);
        padding-right: 12px;
      }

      .cal-presets-title {
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--tohfa-muted, #9AA294);
        margin: 2px 6px 4px;
      }

      .date-option {
        display: block;
        width: 100%;
        text-align: left;
        border: none;
        background: transparent;
        padding: 7px 10px;
        border-radius: 7px;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: background 0.12s ease, color 0.12s ease;
      }

      .date-option:hover,
      .date-option.active {
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
      }

      .cal-panel {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .cal-month-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .cal-month-label {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
      }

      .cal-nav-btn {
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 7px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: var(--tohfa-page, #F7F5EE);
        color: var(--tohfa-ink, #1D2420);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .cal-nav-btn:hover {
        background: var(--tohfa-amber-tint, #FBEEDE);
        border-color: var(--tohfa-amber, #E48932);
        color: var(--tohfa-brown, #8A4E15);
      }

      .cal-weekdays {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        text-align: center;
        font-size: 10px;
        font-weight: 700;
        color: var(--tohfa-muted, #9AA294);
      }

      .cal-days-grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
      }

      .cal-day-btn {
        height: 30px;
        width: 100%;
        padding: 0;
        border: none;
        border-radius: 7px;
        background: transparent;
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background 0.12s ease, color 0.12s ease;
      }

      .cal-day-btn.muted {
        color: #B4BAAD;
        font-weight: 500;
      }

      .cal-day-btn:hover {
        background: var(--tohfa-page, #F7F5EE);
        color: var(--tohfa-brown-deep, #5C3410);
      }

      .cal-day-btn.in-range {
        background: #FBEEDE;
        color: #5C3410;
        border-radius: 4px;
      }

      .cal-day-btn.endpoint {
        background: var(--tohfa-amber, #E48932);
        color: #FFFFFF;
        font-weight: 700;
        border-radius: 7px;
      }

      .cal-day-btn.endpoint:hover {
        background: #CF7622;
        color: #FFFFFF;
      }

      .cal-inputs-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
        padding-top: 6px;
        border-top: 1px solid var(--tohfa-border, #E4E0D3);
      }

      .cal-input-group {
        display: flex;
        flex-direction: column;
        gap: 3px;
      }

      .cal-input-group label {
        font-size: 10px;
        font-weight: 700;
        color: var(--tohfa-muted, #9AA294);
        text-transform: uppercase;
      }

      .cal-date-input {
        width: 100%;
        padding: 5px 8px;
        border-radius: 7px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: var(--tohfa-page, #F7F5EE);
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
        font-size: 11px;
        font-weight: 600;
        outline: none;
      }

      .cal-date-input:focus {
        border-color: var(--tohfa-amber, #E48932);
        background: #FFFFFF;
      }

      .cal-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        padding-top: 4px;
      }

      .cal-btn-cancel {
        padding: 6px 12px;
        border-radius: 7px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #FFFFFF;
        color: var(--tohfa-ink, #1D2420);
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }

      .cal-btn-cancel:hover {
        background: var(--tohfa-page, #F7F5EE);
      }

      .cal-btn-apply {
        padding: 6px 14px;
        border-radius: 7px;
        border: none;
        background: var(--tohfa-amber, #E48932);
        color: #FFFFFF;
        font-family: inherit;
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
      }

      .cal-btn-apply:hover {
        background: #CF7622;
      }

      @media (max-width: 600px) {
        .cal-popover-grid {
          grid-template-columns: 1fr;
        }
        .cal-presets {
          border-right: none;
          border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
          padding-right: 0;
          padding-bottom: 8px;
        }
      }

      .date-select-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-tab, 9px);
        padding: 8px 14px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-dense, 11.5px);
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        transition: border-color 0.15s ease, background 0.15s ease;
      }

      .date-select-btn:hover {
        background: var(--tohfa-page, #F7F5EE);
        border-color: var(--tohfa-amber, #E48932);
      }

      .date-select-btn svg {
        color: var(--tohfa-muted, #9AA294);
      }

      /* 6-Column KPI Grid */
      .kpi-row {
        display: grid;
        grid-template-columns: repeat(6, 1fr);
        gap: 12px;
        margin-bottom: 14px;
      }

      .kpi-card {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 13px 15px;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        min-height: 98px;
        box-shadow: none;
        text-decoration: none;
        transition: border-color 0.15s ease, transform 0.15s ease;
      }

      .kpi-card:hover {
        border-color: var(--tohfa-amber, #E48932);
        transform: translateY(-1px);
      }

      .kpi-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .kpi-label {
        font-size: var(--fs-label, 10.5px);
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-slate, #5C6B63);
      }

      .kpi-icon-chip {
        width: 28px;
        height: 28px;
        border-radius: var(--r-sm, 8px);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }

      .kpi-icon-chip.ok { background: var(--ok-bg, #E6F5ED); color: var(--ok, #1E8E5A); }
      .kpi-icon-chip.warn { background: var(--warn-bg, #FDF3DC); color: var(--warn, #C98A02); }
      .kpi-icon-chip.err { background: var(--err-bg, #FDECEC); color: var(--err, #B3261E); }
      .kpi-icon-chip.info { background: var(--info-bg, #E4EDF5); color: var(--info, #2C6FB0); }
      .kpi-icon-chip.neutral { background: var(--tohfa-amber-tint, #FBEEDE); color: var(--tohfa-brown, #8A4E15); }

      .kpi-val {
        font-size: var(--fs-kpi, 24px);
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.1;
        margin: 8px 0 4px;
      }

      .kpi-sub {
        font-size: 10px;
        font-weight: var(--fw-bold, 700);
        line-height: 1.2;
      }

      .kpi-sub.ok { color: var(--ok, #1E8E5A); }
      .kpi-sub.warn { color: var(--warn, #C98A02); }
      .kpi-sub.err { color: var(--err, #B3261E); }
      .kpi-sub.neutral { color: var(--tohfa-slate, #5C6B63); }

      /* Section Rhythm */
      .section-row {
        display: grid;
        gap: 14px;
        margin-bottom: 14px;
        align-items: stretch;
      }

      .section-row:last-of-type {
        margin-bottom: 0;
      }

      .row-1-6-1 { grid-template-columns: 1.75fr 1fr; }
      .row-1-1 { grid-template-columns: 1.12fr 1fr; }
      .row-1-1-6 { grid-template-columns: 0.85fr 1.38fr; }
      .row-1-2-1-8 { grid-template-columns: 0.96fr 1.04fr; }

      /* Cards Common */
      .dash-card {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-card, 14px);
        padding: 16px 18px;
        box-shadow: none;
        display: flex;
        flex-direction: column;
      }

      .card-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 12px;
      }

      .card-title {
        font-size: var(--fs-card, 14px);
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
        margin: 0;
        line-height: 1.3;
      }

      .card-action-link {
        font-size: var(--fs-cap, 11px);
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-brown, #8A4E15);
        text-decoration: underline;
        cursor: pointer;
        background: none;
        border: none;
        padding: 0;
      }

      .card-action-link:hover {
        color: var(--tohfa-brown-deep, #5C3410);
      }

      /* Chart Legends */
      .chart-legend {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .legend-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: var(--fs-dense, 11.5px);
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate, #5C6B63);
      }

      .legend-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
      }

      .time-btn-sm {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-sm, 8px);
        padding: 4px 10px;
        font-size: 10.5px;
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate, #5C6B63);
        cursor: pointer;
      }

      /* Segmented Bar (Admins by Role) */
      .segmented-total {
        font-size: var(--fs-kpi, 24px);
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
        margin: 0 0 12px;
      }

      .segmented-total span {
        font-size: var(--fs-dense, 11.5px);
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate, #5C6B63);
      }

      .segmented-bar {
        display: flex;
        height: 9px;
        border-radius: 5px;
        overflow: hidden;
        margin-bottom: 16px;
        gap: 2px;
      }

      .bar-seg {
        height: 100%;
        transition: width 0.3s ease;
      }

      .role-legend-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .role-legend-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: var(--fs-dense, 11.5px);
      }

      .role-legend-label {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--tohfa-slate, #5C6B63);
        font-weight: var(--fw-semi, 600);
      }

      .role-legend-count {
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink, #1D2420);
      }

      /* Approvals Inbox list */
      .inbox-list {
        display: flex;
        flex-direction: column;
      }

      .inbox-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 0;
        border-bottom: 1px solid var(--tohfa-divider, #F0EEE4);
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .inbox-item:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .inbox-item:hover {
        background: rgba(247, 245, 238, 0.4);
      }

      .inbox-icon {
        width: 28px;
        height: 28px;
        border-radius: var(--r-sm, 8px);
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }

      .inbox-icon.payout,
      .inbox-icon.promo,
      .inbox-icon.farmer {
        background: #FBEEDE;
        color: #B45F16;
      }

      .inbox-icon.transfer {
        background: #E4EDF5;
        color: #2C6FB0;
      }

      .inbox-icon.stock {
        background: #FDECEC;
        color: #B3261E;
      }

      .inbox-title {
        font-size: var(--fs-dense, 11.5px);
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-ink, #1D2420);
        flex: 1;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .waiting-chip {
        display: inline-flex;
        align-items: center;
        padding: 3px 9px;
        border-radius: var(--r-badge-sm, 6px);
        font-size: 10px;
        font-weight: var(--fw-xbold, 800);
        white-space: nowrap;
      }

      .waiting-chip.amber {
        background: var(--warn-bg, #FDF3DC);
        color: var(--warn, #C98A02);
      }

      .waiting-chip.blue {
        background: var(--info-bg, #E4EDF5);
        color: var(--info, #2C6FB0);
      }

      .waiting-chip.tint {
        background: var(--tohfa-amber-tint, #FBEEDE);
        color: var(--tohfa-brown, #8A4E15);
      }

      .waiting-chip.red {
        background: var(--err-bg, #FDECEC);
        color: var(--err, #B3261E);
      }

      .inbox-chevron {
        color: var(--tohfa-muted, #9AA294);
        flex: none;
      }

      /* Zone Health Table */
      .health-table {
        width: 100%;
        border-collapse: collapse;
      }

      .health-table th {
        text-align: left;
        font-size: var(--fs-table-header, 9.5px);
        font-weight: var(--fw-xbold, 800);
        text-transform: uppercase;
        letter-spacing: 0.3px;
        color: var(--tohfa-muted, #9AA294);
        padding-bottom: 8px;
        border-bottom: 1px solid var(--tohfa-border, #E4E0D3);
      }

      .health-table td {
        padding: 11px 0;
        border-bottom: 1px solid var(--tohfa-divider, #F0EEE4);
        font-size: 12px;
        color: var(--tohfa-ink, #1D2420);
      }

      .health-table tr:last-child td {
        border-bottom: none;
      }

      .badge-pill {
        display: inline-flex;
        align-items: center;
        padding: 3px 9px;
        border-radius: var(--r-badge-sm, 6px);
        font-size: 10px;
        font-weight: var(--fw-bold, 700);
      }

      .badge-pill.ok {
        background: var(--ok-bg, #E6F5ED);
        color: var(--ok, #1E8E5A);
        border: 1px solid var(--ok-bd, #BFE4CF);
      }

      .badge-pill.warn {
        background: var(--warn-bg, #FDF3DC);
        color: var(--warn, #C98A02);
        border: 1px solid var(--warn-bd, #F6D9B3);
      }

      .badge-pill.err {
        background: var(--err-bg, #FDECEC);
        color: var(--err, #B3261E);
        border: 1px solid var(--err-bd, #F3C1C1);
      }

      .badge-pill.info {
        background: var(--info-bg, #E4EDF5);
        color: var(--info, #2C6FB0);
        border: 1px solid var(--info-bd, #D7E8F5);
      }

      .badge-pill.neutral {
        background: var(--tohfa-divider, #F0EEE4);
        color: var(--tohfa-slate, #5C6B63);
      }

      /* Donut Chart (Revenue by Channel) */
      .donut-wrap {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 22px;
        flex: 1;
        padding: 10px 4px;
      }

      .donut-wrap.vertical-stack {
        flex-direction: column;
        gap: 20px;
        padding: 14px 8px;
      }

      .donut-wrap.vertical-stack .donut-legend {
        width: 100%;
        max-width: 240px;
      }

      .donut-legend {
        display: flex;
        flex-direction: column;
        gap: 11px;
        min-width: 158px;
      }

      .donut-legend-item {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: var(--fs-dense, 11.5px);
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-ink, #1D2420);
      }

      .donut-legend-item span.pct {
        font-weight: var(--fw-xbold, 800);
        margin-left: auto;
        padding-left: 10px;
      }

      /* Activity Feed */
      .activity-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .activity-item {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding-bottom: 9px;
        border-bottom: 1px solid var(--tohfa-divider, #F0EEE4);
      }

      .activity-item:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .activity-left {
        display: flex;
        align-items: flex-start;
        gap: 8px;
        min-width: 0;
      }

      .activity-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        margin-top: 5px;
        flex: none;
      }

      .activity-text {
        font-size: var(--fs-dense, 11.5px);
        font-weight: 500;
        color: var(--tohfa-slate, #5C6B63);
        line-height: 1.38;
      }

      .activity-text strong {
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-ink, #1D2420);
      }

      .activity-meta {
        font-size: 10px;
        color: var(--tohfa-muted, #8A9286);
        margin-top: 2px;
      }

      /* Market Control Card */
      .market-head-left {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 0;
      }

      .market-head-icon {
        width: 40px;
        height: 40px;
        border-radius: 10px;
        background: #FBEEDE;
        border: 1px solid #F6D9B3;
        color: #B45F16;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .market-mode-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin: 12px 0 10px;
      }

      .market-mode-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 11px 14px;
        border-radius: 9px;
        border: 1px solid #E5E2D9;
        background: #EFEFED;
        color: #2B332E;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }

      .market-mode-btn:hover:not(.active) {
        background: #E8E5DC;
      }

      .market-mode-btn.active {
        background: var(--tohfa-amber, #E48932);
        border-color: var(--tohfa-amber, #E48932);
        color: #FFFFFF;
      }

      .market-status-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 14px;
      }

      .market-open-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--ok-bg, #E6F5ED);
        color: var(--ok, #1E8E5A);
        border: 1px solid var(--ok-bd, #BFE4CF);
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: var(--fw-bold, 700);
        white-space: nowrap;
      }

      .market-open-chip.closed {
        background: var(--err-bg, #FDF2F2);
        color: var(--err, #B3261E);
        border-color: var(--err-bd, #F5C6C6);
      }

      .market-open-chip.closed .market-dot {
        background: #B3261E;
      }

      .market-btn-group {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin: 0 0 12px;
      }

      .btn-outline-cancel {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid #D97E79;
        border-radius: var(--r-md, 9px);
        padding: 10px 14px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-bold, 700);
        color: #9C2525;
        cursor: pointer;
        transition: background-color 0.15s ease;
      }

      .btn-outline-cancel:hover {
        background: #FDF2F2;
      }

      .btn-amber-action {
        background: var(--tohfa-amber, #E48932);
        border: none;
        border-radius: var(--r-md, 9px);
        padding: 10px 14px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-bold, 700);
        color: #ffffff;
        cursor: pointer;
        transition: background 0.15s ease;
      }

      .btn-amber-action:hover {
        background: var(--tohfa-amber-hover, #C97420);
      }

      /* Order Receiving Permission Controls */
      .perm-toggle {
        position: relative;
        width: 44px;
        height: 24px;
        border-radius: 999px;
        border: none;
        background: #D1D5DB;
        padding: 0;
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 0.18s ease;
      }

      .perm-toggle.on {
        background: #0F9D58;
      }

      .perm-toggle-knob {
        position: absolute;
        top: 3px;
        left: 3px;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #FFFFFF;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.22);
        transition: transform 0.18s ease;
      }

      .perm-toggle.on .perm-toggle-knob {
        transform: translateX(20px);
      }

      .order-option-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
        margin: 0 0 14px;
      }

      .order-option-card {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        padding: 11px 12px;
        border-radius: 10px;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        background: #FFFFFF;
        text-align: left;
        cursor: pointer;
        font-family: inherit;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .order-option-card:hover:not(.selected) {
        border-color: #D8C7AE;
        background: #FCFBF8;
      }

      .order-option-card.selected {
        border: 1.5px solid var(--tohfa-amber, #E48932);
        background: #FDF7EE;
      }

      .order-radio-outer {
        width: 15px;
        height: 15px;
        border-radius: 50%;
        border: 1.5px solid #B9BDB4;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        margin-top: 2px;
        background: #FFFFFF;
      }

      .order-option-card.selected .order-radio-outer {
        border-color: var(--tohfa-amber, #E48932);
      }

      .order-radio-inner {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: var(--tohfa-amber, #E48932);
      }

      .order-option-clock {
        color: #5C6B63;
        flex-shrink: 0;
        margin-top: 1px;
      }

      .order-option-card.selected .order-option-clock {
        color: #C46D1B;
      }

      .order-option-title {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.25;
      }

      .order-option-sub {
        font-size: 10px;
        font-weight: 500;
        color: var(--tohfa-slate, #5C6B63);
        line-height: 1.3;
        margin-top: 2px;
      }

      .order-controls-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        align-items: start;
        margin-bottom: 14px;
      }

      .order-field-label {
        display: block;
        font-size: 11.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1D2420);
        margin-bottom: 6px;
      }

      .order-select-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }

      .order-select-lead-icon {
        position: absolute;
        left: 11px;
        color: #8A9286;
        pointer-events: none;
        display: inline-flex;
      }

      .order-select {
        width: 100%;
        appearance: none;
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 9px;
        padding: 9px 32px 9px 12px;
        background: #FFFFFF;
        font-family: inherit;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1D2420);
        cursor: pointer;
        outline: none;
        transition: border-color 0.15s ease;
      }

      .order-select.with-lead-icon {
        padding-left: 34px;
      }

      .order-select:focus {
        border-color: var(--tohfa-amber, #E48932);
      }

      .order-select-chevron {
        position: absolute;
        right: 11px;
        color: #5C6B63;
        pointer-events: none;
        display: inline-flex;
      }

      .order-till-banner {
        margin-top: 10px;
        background: #E6F5ED;
        border: 1px solid #BFE4CF;
        border-radius: 10px;
        padding: 10px 12px;
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .order-till-banner-icon {
        color: #1E8E5A;
        display: inline-flex;
        flex-shrink: 0;
      }

      .order-till-sub {
        font-size: 10.5px;
        font-weight: 600;
        color: #2A7550;
        line-height: 1.25;
      }

      .order-till-main {
        font-size: 12px;
        font-weight: 800;
        color: #1E8E5A;
        line-height: 1.3;
        margin-top: 1px;
      }

      .order-schedule-till-title {
        font-size: 10.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5C6B63);
        line-height: 1.2;
      }

      .order-schedule-till-val {
        font-size: 11.5px;
        font-weight: 800;
        color: #1E8E5A;
        line-height: 1.3;
        margin-top: 2px;
      }

      .order-schedule-till-val.paused {
        color: var(--tohfa-slate, #5C6B63);
      }

      .schedule-sec-title {
        font-size: 10px;
        font-weight: var(--fw-xbold, 800);
        text-transform: uppercase;
        letter-spacing: 0.4px;
        color: var(--tohfa-muted, #9AA294);
        margin: 8px 0 8px;
      }

      .schedule-item {
        background: var(--tohfa-page, #F7F5EE);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: var(--r-tab, 9px);
        padding: 10px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 8px;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease;
      }

      .schedule-item:hover {
        background: #F1ECE0;
        border-color: #D6D0C0;
      }

      .schedule-item:last-child {
        margin-bottom: 0;
      }

      .schedule-left {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .schedule-icon {
        width: 28px;
        height: 28px;
        border-radius: 7px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
      }

      .schedule-icon.open {
        background: #E6F5ED;
        color: #1E8E5A;
      }

      .schedule-icon.close {
        background: #FDECEC;
        color: #B3261E;
      }

      .schedule-name {
        font-size: var(--fs-dense, 11.5px);
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-ink, #1D2420);
      }

      .schedule-time {
        font-size: 10px;
        color: var(--tohfa-slate, #5C6B63);
        margin-top: 1px;
      }

      /* Quick Actions Grid (Exact 5x3 = 15 Tiles) */
      .quick-actions-grid {
        display: grid;
        grid-template-columns: repeat(5, minmax(0, 1fr));
        gap: 10px;
        flex: 1;
        align-content: start;
      }

      .action-tile {
        background: var(--tohfa-surface, #FFFFFF);
        border: 1px solid var(--tohfa-border, #E4E0D3);
        border-radius: 10px;
        padding: 14px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        gap: 8px;
        min-height: 88px;
        cursor: pointer;
        text-decoration: none;
        font-family: inherit;
        appearance: none;
        width: 100%;
        box-shadow: 0 1px 2px rgba(29, 36, 32, 0.02);
        transition: border-color 0.16s ease, background-color 0.16s ease, box-shadow 0.16s ease, transform 0.16s ease;
      }

      .action-tile:hover {
        border-color: var(--tohfa-amber, #E48932);
        background: #FFFBF4;
        box-shadow: 0 4px 12px rgba(92, 52, 16, 0.08);
        transform: translateY(-2px);
      }

      .toast-msg {
        position: fixed;
        bottom: 24px;
        right: 28px;
        background: var(--tohfa-ink, #1D2420);
        color: #ffffff;
        padding: 12px 20px;
        border-radius: 10px;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.2);
        z-index: 1200;
        display: flex;
        align-items: center;
        gap: 10px;
        animation: fadeInToast 0.2s ease;
      }

      @keyframes fadeInToast {
        from { opacity: 0; transform: translateY(10px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .action-tile-icon {
        width: 24px;
        height: 24px;
        color: #B45F16;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        transition: color 0.16s ease, transform 0.16s ease;
      }

      .action-tile:hover .action-tile-icon {
        color: var(--tohfa-amber, #E48932);
        transform: translateY(-1px);
      }

      .action-tile-label {
        font-size: 11px;
        font-weight: var(--fw-bold, 700);
        color: var(--tohfa-ink, #1D2420);
        line-height: 1.25;
      }

      /* Responsive */
      @media (max-width: 1200px) {
        .kpi-row { grid-template-columns: repeat(3, 1fr); }
        .row-1-6-1, .row-1-1, .row-1-1-6, .row-1-2-1-8 { grid-template-columns: 1fr; }
        .quick-actions-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
      }
    `,
  ],
  template: `
    <!-- Top Bar with Title and Date Filter -->
    <div class="page-header">
      <h1 class="page-header-title">Super Admin Dashboard</h1>

      <div class="date-menu-wrap" (click)="$event.stopPropagation()">
        <button class="date-select-btn" type="button" (click)="toggleDateMenu()">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <rect width="18" height="18" x="3" y="4" rx="2" ry="2"></rect>
            <line x1="16" x2="16" y1="2" y2="6"></line>
            <line x1="8" x2="8" y1="2" y2="6"></line>
            <line x1="3" x2="21" y1="10" y2="10"></line>
          </svg>
          <span>{{ selectedDateRange() }}</span>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"></polyline>
          </svg>
        </button>

        <div class="date-dropdown" *ngIf="dateMenuOpen()">
          <div class="cal-popover-grid">
            <div class="cal-presets">
              <div class="cal-presets-title">Quick Range</div>
              <button
                type="button"
                class="date-option"
                *ngFor="let preset of dateRanges"
                [class.active]="selectedPreset() === preset.id"
                (click)="applyPreset(preset.id)"
              >
                {{ preset.label }}
              </button>
              <button
                type="button"
                class="date-option"
                [class.active]="selectedPreset() === 'custom'"
                (click)="selectedPreset.set('custom')"
              >
                Custom Calendar
              </button>
            </div>

            <div class="cal-panel">
              <div class="cal-month-bar">
                <button type="button" class="cal-nav-btn" aria-label="Previous month" (click)="shiftCalendarMonth(-1)">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 18 9 12 15 6"></polyline>
                  </svg>
                </button>
                <span class="cal-month-label">{{ calendarMonthLabel() }}</span>
                <button type="button" class="cal-nav-btn" aria-label="Next month" (click)="shiftCalendarMonth(1)">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 18 15 12 9 6"></polyline>
                  </svg>
                </button>
              </div>

              <div class="cal-weekdays">
                <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
              </div>

              <div class="cal-days-grid">
                <button
                  type="button"
                  *ngFor="let cell of calendarCells()"
                  class="cal-day-btn"
                  [class.muted]="!cell.inCurrentMonth"
                  [class.in-range]="isDayInRange(cell.iso)"
                  [class.endpoint]="isDayEndpoint(cell.iso)"
                  (click)="onCalendarDayClick(cell.iso)"
                >
                  {{ cell.day }}
                </button>
              </div>

              <div class="cal-inputs-row">
                <div class="cal-input-group">
                  <label for="dash-from-date">From</label>
                  <input
                    id="dash-from-date"
                    type="date"
                    class="cal-date-input"
                    [ngModel]="draftStartDate()"
                    (ngModelChange)="onDraftDateInput('start', $event)"
                  />
                </div>
                <div class="cal-input-group">
                  <label for="dash-to-date">To</label>
                  <input
                    id="dash-to-date"
                    type="date"
                    class="cal-date-input"
                    [ngModel]="draftEndDate() || draftStartDate()"
                    (ngModelChange)="onDraftDateInput('end', $event)"
                  />
                </div>
              </div>

              <div class="cal-footer">
                <button type="button" class="cal-btn-cancel" (click)="dateMenuOpen.set(false)">Cancel</button>
                <button type="button" class="cal-btn-apply" (click)="applyCustomCalendar()">Apply</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 6 KPI CARDS -->
    <div class="kpi-row">
      <a class="kpi-card" *ngFor="let kpi of kpis" [routerLink]="kpi.link" [queryParams]="kpi.queryParams ?? null">
        <div class="kpi-top">
          <span class="kpi-label">{{ kpi.label }}</span>
          <div class="kpi-icon-chip" [ngClass]="kpi.iconType">
            <!-- Dynamic Mini Icon -->
            <svg *ngIf="kpi.icon === 'admin'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
            <svg *ngIf="kpi.icon === 'farmer'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 20a6 6 0 0 0-12 0"></path>
              <circle cx="12" cy="10" r="4"></circle>
              <circle cx="12" cy="12" r="10"></circle>
            </svg>
            <svg *ngIf="kpi.icon === 'inbox'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>
              <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>
            </svg>
            <svg *ngIf="kpi.icon === 'warehouse'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
            <svg *ngIf="kpi.icon === 'revenue'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="12" x2="12" y1="2" y2="22"></line>
              <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>
            </svg>
            <svg *ngIf="kpi.icon === 'dispute'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m14 13-7.5 7.5"></path>
              <path d="m16 9 3 3"></path>
              <path d="m19 6 2 2"></path>
              <path d="m8.5 7.5 5 5"></path>
            </svg>
          </div>
        </div>
        <div class="kpi-val">{{ kpi.value }}</div>
        <div class="kpi-sub" [ngClass]="kpi.subType">{{ kpi.sub }}</div>
      </a>
    </div>

    <!-- ROW 1: PLATFORM SALES & PROCUREMENT CHART + ADMINS BY ROLE -->
    <div class="section-row row-1-6-1">
      <!-- Sales & Procurement Line Chart -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Platform Sales & Procurement</h3>
          <div class="chart-legend">
            <span class="legend-pill">
              <span class="legend-dot" style="background: var(--tohfa-amber, #E48932);"></span>
              Sales (₹)
            </span>
            <span class="legend-pill">
              <span class="legend-dot" style="background: var(--info, #2C6FB0);"></span>
              Procurement (₹)
            </span>
            <button class="time-btn-sm" type="button">Last 30 days</button>
          </div>
        </div>

        <!-- SVG Line Chart with Crisp Polyline Paths and Floating Tooltip -->
        <div style="position: relative; width: 100%; height: 210px;">
          <svg width="100%" height="182" viewBox="0 0 650 182" preserveAspectRatio="none" style="overflow: visible;">
            <!-- Grid Lines -->
            <line x1="0" y1="26" x2="650" y2="26" stroke="#F0EEE4" stroke-width="1"></line>
            <line x1="0" y1="65" x2="650" y2="65" stroke="#F0EEE4" stroke-width="1"></line>
            <line x1="0" y1="104" x2="650" y2="104" stroke="#F0EEE4" stroke-width="1"></line>
            <line x1="0" y1="143" x2="650" y2="143" stroke="#F0EEE4" stroke-width="1"></line>

            <!-- Sales Line (Amber #E48932) -->
            <polyline
              points="18,128 118,112 220,118 320,76 420,90 520,44 620,42"
              fill="none"
              stroke="#E48932"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            ></polyline>

            <!-- Procurement Line (Blue #2C6FB0) -->
            <polyline
              points="18,162 118,152 220,156 320,136 420,140 520,110 620,104"
              fill="none"
              stroke="#2C6FB0"
              stroke-width="2.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            ></polyline>

            <!-- End Dots -->
            <circle cx="620" cy="42" r="4.5" fill="#E48932"></circle>
            <circle cx="620" cy="104" r="4.5" fill="#2C6FB0"></circle>
          </svg>

          <!-- Floating Tooltip Box matching Design -->
          <div style="position: absolute; right: 24px; top: 6px; background: #1D2420; color: #FFFFFF; padding: 6px 11px; border-radius: 7px; font-size: 10px; font-weight: 700; line-height: 1.4; pointer-events: none; box-shadow: 0 4px 12px rgba(0,0,0,0.28);">
            <div>Sales ₹18.4L (platform)</div>
            <div style="color: #D2D5CE;">Procure ₹11.1L (platform)</div>
          </div>

          <!-- X-Axis Labels -->
          <div style="display: flex; justify-content: space-between; font-size: 9px; color: #9AA294; font-weight: 700; margin-top: 6px;">
            <span>Oct 1</span>
            <span>Oct 31</span>
          </div>
        </div>
      </div>

      <!-- Admins by Role Card -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Admins by Role</h3>
        </div>

        <div class="segmented-total">
          38 <span>total admins</span>
        </div>

        <!-- Segmented Bar -->
        <div class="segmented-bar">
          <div class="bar-seg" style="width: 5%; background: var(--tohfa-brown, #8A4E15);"></div>
          <div class="bar-seg" style="width: 21%; background: var(--tohfa-amber, #E48932);"></div>
          <div class="bar-seg" style="width: 32%; background: var(--info, #2C6FB0);"></div>
          <div class="bar-seg" style="width: 16%; background: var(--ok, #1E8E5A);"></div>
          <div class="bar-seg" style="width: 26%; background: var(--warn, #C98A02);"></div>
        </div>

        <!-- Breakdown List -->
        <div class="role-legend-list">
          <div class="role-legend-item">
            <span class="role-legend-label">
              <span class="legend-dot" style="background: var(--tohfa-brown, #8A4E15);"></span>
              Super Admins
            </span>
            <span class="role-legend-count">2</span>
          </div>
          <div class="role-legend-item">
            <span class="role-legend-label">
              <span class="legend-dot" style="background: var(--tohfa-amber, #E48932);"></span>
              TOHFA Admins
            </span>
            <span class="role-legend-count">8</span>
          </div>
          <div class="role-legend-item">
            <span class="role-legend-label">
              <span class="legend-dot" style="background: var(--info, #2C6FB0);"></span>
              Farmer Admins
            </span>
            <span class="role-legend-count">12</span>
          </div>
          <div class="role-legend-item">
            <span class="role-legend-label">
              <span class="legend-dot" style="background: var(--ok, #1E8E5A);"></span>
              Main Warehouse Admins
            </span>
            <span class="role-legend-count">6</span>
          </div>
          <div class="role-legend-item">
            <span class="role-legend-label">
              <span class="legend-dot" style="background: var(--warn, #C98A02);"></span>
              Sub Warehouse Admins
            </span>
            <span class="role-legend-count">10</span>
          </div>
        </div>
      </div>
    </div>

    <!-- ROW 2: APPROVALS INBOX + ZONE & WAREHOUSE HEALTH -->
    <div class="section-row row-1-1">
      <!-- Approvals Inbox -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Approvals Inbox</h3>
          <a class="card-action-link" routerLink="/approvals" [queryParams]="{ from: 'dashboard' }">View All (7)</a>
        </div>

        <div class="inbox-list">
          <div class="inbox-item" *ngFor="let item of approvals" (click)="onApprovalItemClick(item)" style="cursor: pointer;">
            <div class="inbox-icon" [ngClass]="item.icon">
              <svg *ngIf="item.icon === 'payout'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="20" height="14" x="2" y="5" rx="2"></rect>
                <line x1="2" x2="22" y1="10" y2="10"></line>
              </svg>
              <svg *ngIf="item.icon === 'transfer'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"></path>
                <path d="M15 18H9"></path>
                <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"></path>
                <circle cx="17" cy="18" r="2"></circle>
                <circle cx="7" cy="18" r="2"></circle>
              </svg>
              <svg *ngIf="item.icon === 'promo'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <rect width="16" height="20" x="4" y="2" rx="2" ry="2"></rect>
                <path d="M9 22v-4h6v4"></path>
                <path d="M8 6h.01"></path>
                <path d="M16 6h.01"></path>
                <path d="M12 6h.01"></path>
                <path d="M12 10h.01"></path>
                <path d="M12 14h.01"></path>
                <path d="M16 10h.01"></path>
                <path d="M16 14h.01"></path>
                <path d="M8 10h.01"></path>
                <path d="M8 14h.01"></path>
              </svg>
              <svg *ngIf="item.icon === 'stock'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path>
                <path d="m3.3 7 8.7 5 8.7-5"></path>
                <path d="M12 22V12"></path>
              </svg>
              <svg *ngIf="item.icon === 'farmer'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
                <circle cx="9" cy="7" r="4"></circle>
                <path d="M22 21v-2a4 4 0 0 0-3-3.87"></path>
                <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
              </svg>
            </div>
            <div class="inbox-title">{{ item.title }}</div>
            <span class="waiting-chip" [ngClass]="item.waitType">{{ item.wait }}</span>
            <svg class="inbox-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <polyline points="9 18 15 12 9 6"></polyline>
            </svg>
          </div>
        </div>
      </div>

      <!-- Zone & Warehouse Health -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Zone & Warehouse Health</h3>
          <a class="card-action-link" [routerLink]="['/zones']" [queryParams]="{ view: 'map', from: 'dashboard' }">Open Map</a>
        </div>

        <table class="health-table">
          <thead>
            <tr>
              <th>ZONE</th>
              <th>FARMERS</th>
              <th>STATUS</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let z of zones">
              <td style="font-weight: 700;">{{ z.zone }}</td>
              <td style="font-weight: 700;">{{ z.farmers }}</td>
              <td>
                <span class="badge-pill" [ngClass]="z.statusType">{{ z.status }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- ROW 3: REVENUE BY CHANNEL + MARKET CONTROL -->
    <div class="section-row row-1-1-6">
      <!-- Revenue by Channel (Donut Chart) -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Revenue by Channel</h3>
        </div>

        <div class="donut-wrap" [class.vertical-stack]="marketControlMode() === 'ordering'">
          <!-- Inline SVG Donut Chart -->
          <svg [attr.width]="marketControlMode() === 'ordering' ? 142 : 128" [attr.height]="marketControlMode() === 'ordering' ? 142 : 128" viewBox="0 0 36 36">
            <path
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              fill="none"
              stroke="#F0EEE4"
              stroke-width="6.2"
            ></path>
            <path
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              fill="none"
              stroke="#E48932"
              stroke-width="6.2"
              stroke-dasharray="42, 100"
            ></path>
            <path
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              fill="none"
              stroke="#2C6FB0"
              stroke-width="6.2"
              stroke-dasharray="26, 100"
              stroke-dashoffset="-42"
            ></path>
            <path
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              fill="none"
              stroke="#C98A02"
              stroke-width="6.2"
              stroke-dasharray="20, 100"
              stroke-dashoffset="-68"
            ></path>
            <path
              d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              fill="none"
              stroke="#6B4FA0"
              stroke-width="6.2"
              stroke-dasharray="12, 100"
              stroke-dashoffset="-88"
            ></path>
          </svg>

          <!-- Legend -->
          <div class="donut-legend">
            <div class="donut-legend-item">
              <span class="legend-dot" style="background: #E48932;"></span>
              <span>Direct Sales</span>
              <span class="pct">42%</span>
            </div>
            <div class="donut-legend-item">
              <span class="legend-dot" style="background: #2C6FB0;"></span>
              <span>Online Orders</span>
              <span class="pct">26%</span>
            </div>
            <div class="donut-legend-item">
              <span class="legend-dot" style="background: #C98A02;"></span>
              <span>Market Sales</span>
              <span class="pct">20%</span>
            </div>
            <div class="donut-legend-item">
              <span class="legend-dot" style="background: #6B4FA0;"></span>
              <span>B2B / HORECA</span>
              <span class="pct">12%</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Market Control / Order Receiving Permission -->
      <div class="dash-card">
        <div class="card-head" style="margin-bottom: 4px; align-items: flex-start;">
          <div class="market-head-left">
            <div class="market-head-icon">
              <svg *ngIf="marketControlMode() === 'listing'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"></path>
                <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"></path>
                <path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"></path>
                <path d="M2 7h20"></path>
                <path d="M22 7v3a2 2 0 0 1-2 2a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"></path>
              </svg>
              <svg *ngIf="marketControlMode() === 'ordering'" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="8" cy="21" r="1"></circle>
                <circle cx="19" cy="21" r="1"></circle>
                <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
              </svg>
            </div>
            <div>
              <h3 class="card-title">
                {{ marketControlMode() === 'listing' ? 'Market Control' : 'Order Receiving Permission' }}
              </h3>
              <p style="font-size: 11.5px; color: var(--tohfa-slate, #5C6B63); margin: 3px 0 0;">
                {{
                  marketControlMode() === 'listing'
                    ? 'Manage live market availability for customers.'
                    : 'Allow warehouses to receive customer orders beyond the market time.'
                }}
              </p>
            </div>
          </div>

          <span *ngIf="marketControlMode() === 'listing'" class="market-open-chip" [class.closed]="!isMarketOpen()">
            <span class="market-dot" [style.background]="isMarketOpen() ? '#1E8E5A' : '#B3261E'" style="width: 6px; height: 6px; border-radius: 50%;"></span>
            {{ isMarketOpen() ? 'Market is Open' : 'Market is Closed' }}
          </span>

          <button
            *ngIf="marketControlMode() === 'ordering'"
            type="button"
            class="perm-toggle"
            role="switch"
            [attr.aria-checked]="orderReceivingEnabled()"
            aria-label="Toggle order receiving permission"
            [class.on]="orderReceivingEnabled()"
            (click)="toggleOrderReceivingPermission()"
          >
            <span class="perm-toggle-knob"></span>
          </button>
        </div>

        <div class="market-mode-row">
          <button
            type="button"
            class="market-mode-btn"
            [class.active]="marketControlMode() === 'listing'"
            (click)="setMarketControlMode('listing')"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"></path>
              <path d="M7 7h.01"></path>
            </svg>
            <span>Product Listing (Farmers)</span>
          </button>

          <button
            type="button"
            class="market-mode-btn"
            [class.active]="marketControlMode() === 'ordering'"
            (click)="setMarketControlMode('ordering')"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="8" cy="21" r="1"></circle>
              <circle cx="19" cy="21" r="1"></circle>
              <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
            </svg>
            <span>Order Receiving (Customers)</span>
          </button>
        </div>

        <!-- Product Listing (Farmers) Body -->
        <ng-container *ngIf="marketControlMode() === 'listing'">
          <div class="market-btn-group">
            <button class="btn-outline-cancel" type="button" (click)="onMarketToggleClick()">
              {{ isMarketOpen() ? 'Close Market' : 'Open Market' }}
            </button>
            <button
              class="btn-amber-action"
              type="button"
              (click)="openMarketSchedule(isMarketOpen() ? 'close' : 'open')"
            >
              Schedule Open / Close
            </button>
          </div>

          <div class="schedule-sec-title">Upcoming Schedules</div>

          <div class="schedule-item" *ngFor="let s of schedules()" (click)="openMarketSchedule(s.type)">
            <div class="schedule-left">
              <div class="schedule-icon" [ngClass]="s.type">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2"></rect>
                  <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
                </svg>
              </div>
              <div>
                <div class="schedule-name">{{ s.name }}</div>
                <div class="schedule-time">{{ s.time }}</div>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="badge-pill ok">{{ s.status }}</span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2">
                <circle cx="12" cy="12" r="1"></circle>
                <circle cx="12" cy="5" r="1"></circle>
                <circle cx="12" cy="19" r="1"></circle>
              </svg>
            </div>
          </div>
        </ng-container>

        <!-- Order Receiving (Customers) Body -->
        <ng-container *ngIf="marketControlMode() === 'ordering'">
          <div class="order-option-grid">
            <button
              type="button"
              class="order-option-card"
              [class.selected]="orderRuleType() === 'extended'"
              (click)="selectOrderRuleType('extended')"
            >
              <span class="order-radio-outer">
                <span class="order-radio-inner" *ngIf="orderRuleType() === 'extended'"></span>
              </span>
              <span class="order-option-clock">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
              </span>
              <div>
                <div class="order-option-title">Extended Time (Run Extra)</div>
                <div class="order-option-sub">Keep order receiving open for additional time.</div>
              </div>
            </button>

            <button
              type="button"
              class="order-option-card"
              [class.selected]="orderRuleType() === 'early_close'"
              (click)="selectOrderRuleType('early_close')"
            >
              <span class="order-radio-outer">
                <span class="order-radio-inner" *ngIf="orderRuleType() === 'early_close'"></span>
              </span>
              <span class="order-option-clock">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
              </span>
              <div>
                <div class="order-option-title">Early Close (Close Sooner)</div>
                <div class="order-option-sub">Close order receiving earlier than market close.</div>
              </div>
            </button>
          </div>

          <div class="order-controls-grid">
            <div>
              <label class="order-field-label" for="extend-by-select">Extend By</label>
              <div class="order-select-wrap">
                <select
                  id="extend-by-select"
                  class="order-select"
                  [ngModel]="extendByHours()"
                  (ngModelChange)="onExtendByChange($event)"
                >
                  <option *ngFor="let h of extendHourOptions" [ngValue]="h.hours">{{ h.label }}</option>
                </select>
                <span class="order-select-chevron">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </span>
              </div>

              <div class="order-till-banner">
                <span class="order-till-banner-icon">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <line x1="12" x2="12" y1="16" y2="12"></line>
                    <line x1="12" x2="12.01" y1="8" y2="8"></line>
                  </svg>
                </span>
                <div>
                  <div class="order-till-sub">Market Close: 06:00 PM</div>
                  <div class="order-till-main">Order Receiving Till: {{ orderReceivingTillTime() }}</div>
                </div>
              </div>
            </div>

            <div>
              <label class="order-field-label" for="close-at-select">Close At</label>
              <div class="order-select-wrap">
                <span class="order-select-lead-icon">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <circle cx="12" cy="12" r="10"></circle>
                    <polyline points="12 6 12 12 16 14"></polyline>
                  </svg>
                </span>
                <select
                  id="close-at-select"
                  class="order-select with-lead-icon"
                  [ngModel]="earlyCloseTime()"
                  (ngModelChange)="onEarlyCloseTimeChange($event)"
                >
                  <option value="">Select time</option>
                  <option *ngFor="let slot of earlyCloseOptions" [value]="slot">{{ slot }}</option>
                </select>
                <span class="order-select-chevron">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </span>
              </div>
            </div>
          </div>

          <div class="schedule-sec-title">Upcoming Schedules</div>

          <div class="schedule-item" (click)="openMarketSchedule('close')">
            <div class="schedule-left">
              <div class="schedule-icon open">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="8" cy="21" r="1"></circle>
                  <circle cx="19" cy="21" r="1"></circle>
                  <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
                </svg>
              </div>
              <div>
                <div class="order-schedule-till-title">Order Receiving Till</div>
                <div class="order-schedule-till-val" [class.paused]="!orderReceivingEnabled()">
                  {{ orderScheduleSummary() }}
                </div>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span class="badge-pill" [ngClass]="orderReceivingEnabled() ? 'ok' : 'neutral'">
                {{ orderReceivingEnabled() ? 'Scheduled' : 'Paused' }}
              </span>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#9AA294" stroke-width="2">
                <circle cx="12" cy="12" r="1"></circle>
                <circle cx="12" cy="5" r="1"></circle>
                <circle cx="12" cy="19" r="1"></circle>
              </svg>
            </div>
          </div>
        </ng-container>
      </div>
    </div>

    <!-- ROW 4: PLATFORM ACTIVITY + QUICK ACTIONS -->
    <div class="section-row row-1-2-1-8">
      <!-- Platform Activity Feed -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Platform Activity</h3>
        </div>

        <div class="activity-list">
          <div class="activity-item" *ngFor="let act of activities">
            <div class="activity-left">
              <span class="activity-dot" [style.background]="act.dotColor"></span>
              <div>
                <div class="activity-text">
                  <strong>{{ act.lead }}</strong><span *ngIf="act.detail"> · {{ act.detail }}</span>
                </div>
                <div class="activity-meta">{{ act.meta }}</div>
              </div>
            </div>
            <span *ngIf="act.badge" class="badge-pill" [ngClass]="act.badgeType">{{ act.badge }}</span>
          </div>
        </div>
      </div>

      <!-- Quick Actions (5x3 Grid) -->
      <div class="dash-card">
        <div class="card-head">
          <h3 class="card-title">Quick Actions</h3>
        </div>

        <ng-template #qaIconTpl let-icon>
          <div class="action-tile-icon">
            <svg *ngIf="icon === 'person_add'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <line x1="19" x2="19" y1="8" y2="14"></line>
              <line x1="22" x2="16" y1="11" y2="11"></line>
            </svg>
            <svg *ngIf="icon === 'inbox'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>
              <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>
            </svg>
            <svg *ngIf="icon === 'tag'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z"></path>
              <path d="M7 7h.01"></path>
            </svg>
            <svg *ngIf="icon === 'donut'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <circle cx="12" cy="12" r="4"></circle>
            </svg>
            <svg *ngIf="icon === 'sync'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m17 2 4 4-4 4"></path>
              <path d="M3 11v-1a4 4 0 0 1 4-4h14"></path>
              <path d="m7 22-4-4 4-4"></path>
              <path d="M21 13v1a4 4 0 0 1-4 4H3"></path>
            </svg>
            <svg *ngIf="icon === 'tune'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="21" x2="14" y1="4" y2="4"></line>
              <line x1="10" x2="3" y1="4" y2="4"></line>
              <line x1="21" x2="12" y1="12" y2="12"></line>
              <line x1="8" x2="3" y1="12" y2="12"></line>
              <line x1="21" x2="16" y1="20" y2="20"></line>
              <line x1="12" x2="3" y1="20" y2="20"></line>
            </svg>
            <svg *ngIf="icon === 'cash'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect width="20" height="14" x="2" y="5" rx="2"></rect>
              <circle cx="12" cy="12" r="2.5"></circle>
            </svg>
            <svg *ngIf="icon === 'work'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect width="16" height="20" x="4" y="2" rx="2"></rect>
              <line x1="8" x2="16" y1="6" y2="6"></line>
              <line x1="8" x2="16" y1="10" y2="10"></line>
              <line x1="8" x2="12" y1="14" y2="14"></line>
            </svg>
            <svg *ngIf="icon === 'warehouse'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>
              <polyline points="9 22 9 12 15 12 15 22"></polyline>
            </svg>
            <svg *ngIf="icon === 'add'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9"></circle>
              <line x1="12" x2="12" y1="8" y2="16"></line>
              <line x1="8" x2="16" y1="12" y2="12"></line>
            </svg>
            <svg *ngIf="icon === 'goods'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path>
              <path d="m3.3 7 8.7 5 8.7-5"></path>
              <path d="M12 22V12"></path>
            </svg>
            <svg *ngIf="icon === 'list'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="8" x2="21" y1="6" y2="6"></line>
              <line x1="8" x2="21" y1="12" y2="12"></line>
              <line x1="8" x2="21" y1="18" y2="18"></line>
              <line x1="3" x2="3.01" y1="6" y2="6"></line>
              <line x1="3" x2="3.01" y1="12" y2="12"></line>
              <line x1="3" x2="3.01" y1="18" y2="18"></line>
            </svg>
            <svg *ngIf="icon === 'orders'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" x2="8" y1="13" y2="13"></line>
              <line x1="16" x2="8" y1="17" y2="17"></line>
            </svg>
            <svg *ngIf="icon === 'create_order'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"></path>
              <path d="M7 2v20"></path>
              <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"></path>
            </svg>
          </div>
        </ng-template>

        <div class="quick-actions-grid">
          <ng-container *ngFor="let qa of quickActions">
            <button
              *ngIf="qa.action"
              type="button"
              class="action-tile"
              (click)="handleQuickAction(qa.action)"
            >
              <ng-container *ngTemplateOutlet="qaIconTpl; context: { $implicit: qa.icon }"></ng-container>
              <div class="action-tile-label">{{ qa.label }}</div>
            </button>

            <a
              *ngIf="!qa.action"
              [routerLink]="qa.link"
              [queryParams]="qa.queryParams ?? null"
              class="action-tile"
            >
              <ng-container *ngTemplateOutlet="qaIconTpl; context: { $implicit: qa.icon }"></ng-container>
              <div class="action-tile-label">{{ qa.label }}</div>
            </a>
          </ng-container>
        </div>
      </div>
    </div>

    <!-- MODALS -->
    <tohfa-work-queue-modal
      *ngIf="workQueueModalOpen()"
      (close)="workQueueModalOpen.set(false)"
    />

    <tohfa-market-control-modal
      *ngIf="marketControlModalOpen()"
      [mode]="marketControlModalMode()"
      (close)="marketControlModalOpen.set(false)"
      (marketStatusChanged)="onMarketStatusChanged($event)"
      (scheduleSaved)="onScheduleSaved($event)"
    />

    <!-- TOAST NOTIFICATION -->
    <div class="toast-msg" *ngIf="toastMessage()">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#8ED18C" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>
      <span>{{ toastMessage() }}</span>
    </div>
  `,
})
export class DashboardComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly workQueueModalOpen = signal(false);
  readonly isMarketOpen = signal(true);
  readonly marketControlMode = signal<'listing' | 'ordering'>('listing');
  readonly orderReceivingEnabled = signal(true);
  readonly orderRuleType = signal<'extended' | 'early_close'>('extended');
  readonly extendByHours = signal(2);
  readonly earlyCloseTime = signal('');
  readonly extendHourOptions = [
    { hours: 1, label: '1 Hour' },
    { hours: 2, label: '2 Hours' },
    { hours: 3, label: '3 Hours' },
    { hours: 4, label: '4 Hours' },
  ] as const;
  readonly earlyCloseOptions = ['05:30 PM', '05:00 PM', '04:30 PM', '04:00 PM', '03:30 PM'] as const;

  readonly orderReceivingTillTime = computed(() => {
    if (this.orderRuleType() === 'early_close' && this.earlyCloseTime()) {
      return this.earlyCloseTime();
    }
    const hour24 = 18 + Number(this.extendByHours() || 0);
    const h12 = hour24 > 12 ? hour24 - 12 : hour24;
    const ampm = hour24 >= 12 ? 'PM' : 'AM';
    return `${String(h12).padStart(2, '0')}:00 ${ampm}`;
  });

  readonly orderScheduleSummary = computed(() => {
    const till = this.orderReceivingTillTime();
    if (!this.orderReceivingEnabled()) {
      return `${till} (Disabled)`;
    }
    if (this.orderRuleType() === 'early_close' && this.earlyCloseTime()) {
      return `${till} (Early Close)`;
    }
    const hrs = Number(this.extendByHours() || 0);
    return `${till} (Extended +${hrs} ${hrs === 1 ? 'Hour' : 'Hours'})`;
  });
  readonly marketControlModalOpen = signal(false);
  readonly marketControlModalMode = signal<MarketModalMode>('schedule_open');
  readonly toastMessage = signal<string | null>(null);
  readonly dateMenuOpen = signal(false);
  readonly dateRanges = [
    { id: 'oct_2026', label: 'Oct 1 – Oct 31, 2026' },
    { id: 'last_30', label: 'Last 30 days' },
    { id: 'last_7', label: 'Last 7 days' },
    { id: 'quarter', label: 'This Quarter' },
  ] as const;
  readonly selectedPreset = signal<string>('oct_2026');
  readonly startDate = signal('2026-10-01');
  readonly endDate = signal('2026-10-31');
  readonly draftStartDate = signal('2026-10-01');
  readonly draftEndDate = signal<string | null>('2026-10-31');
  readonly calendarYear = signal(2026);
  readonly calendarMonth = signal(9); // 0-indexed (9 = October)
  readonly selectedDateRange = signal('Oct 1 – Oct 31, 2026');

  readonly calendarMonthLabel = computed(() => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    return `${months[this.calendarMonth()]} ${this.calendarYear()}`;
  });

  readonly calendarCells = computed<CalendarDayCell[]>(() => {
    const year = this.calendarYear();
    const month = this.calendarMonth();
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const prevMonthDays = new Date(year, month, 0).getDate();
    const cells: CalendarDayCell[] = [];

    const pad = (n: number): string => String(n).padStart(2, '0');
    const toIso = (y: number, mZero: number, d: number): string => {
      const dt = new Date(y, mZero, d);
      return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
    };

    for (let i = firstWeekday - 1; i >= 0; i--) {
      const day = prevMonthDays - i;
      cells.push({ iso: toIso(year, month - 1, day), day, inCurrentMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIso(year, month, d), day: d, inCurrentMonth: true });
    }
    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      cells.push({ iso: toIso(year, month + 1, d), day: d, inCurrentMonth: false });
    }
    return cells;
  });

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.dateMenuOpen()) {
      this.dateMenuOpen.set(false);
    }
  }

  toggleDateMenu(): void {
    const nextOpen = !this.dateMenuOpen();
    if (nextOpen) {
      this.draftStartDate.set(this.startDate());
      this.draftEndDate.set(this.endDate());
      this.focusCalendarOnIso(this.startDate());
    }
    this.dateMenuOpen.set(nextOpen);
  }

  shiftCalendarMonth(delta: number): void {
    const d = new Date(this.calendarYear(), this.calendarMonth() + delta, 1);
    this.calendarYear.set(d.getFullYear());
    this.calendarMonth.set(d.getMonth());
  }

  onCalendarDayClick(iso: string): void {
    this.selectedPreset.set('custom');
    const start = this.draftStartDate();
    const end = this.draftEndDate();
    if (!start || end !== null) {
      this.draftStartDate.set(iso);
      this.draftEndDate.set(null);
      return;
    }
    if (iso < start) {
      this.draftStartDate.set(iso);
      this.draftEndDate.set(start);
    } else {
      this.draftEndDate.set(iso);
    }
  }

  onDraftDateInput(which: 'start' | 'end', value: string): void {
    if (!value) return;
    this.selectedPreset.set('custom');
    if (which === 'start') {
      this.draftStartDate.set(value);
      const curEnd = this.draftEndDate();
      if (curEnd && value > curEnd) {
        this.draftEndDate.set(value);
      }
      this.focusCalendarOnIso(value);
    } else {
      const curStart = this.draftStartDate();
      if (value < curStart) {
        this.draftStartDate.set(value);
        this.draftEndDate.set(curStart);
      } else {
        this.draftEndDate.set(value);
      }
      this.focusCalendarOnIso(value);
    }
  }

  isDayEndpoint(iso: string): boolean {
    const s = this.draftStartDate();
    const e = this.draftEndDate();
    return iso === s || (e !== null && iso === e);
  }

  isDayInRange(iso: string): boolean {
    const s = this.draftStartDate();
    const e = this.draftEndDate();
    if (!s || !e) return false;
    return iso >= s && iso <= e;
  }

  applyPreset(id: string): void {
    const pad = (n: number): string => String(n).padStart(2, '0');
    const fmt = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const ref = new Date(2026, 9, 31); // Oct 31, 2026 portal reference date

    let from = '2026-10-01';
    let to = '2026-10-31';
    let label = 'Oct 1 – Oct 31, 2026';

    if (id === 'last_30') {
      const s = new Date(ref);
      s.setDate(s.getDate() - 29);
      from = fmt(s);
      to = fmt(ref);
      label = this.formatRangeLabel(from, to);
    } else if (id === 'last_7') {
      const s = new Date(ref);
      s.setDate(s.getDate() - 6);
      from = fmt(s);
      to = fmt(ref);
      label = this.formatRangeLabel(from, to);
    } else if (id === 'quarter') {
      from = '2026-10-01';
      to = '2026-12-31';
      label = this.formatRangeLabel(from, to);
    }

    this.selectedPreset.set(id);
    this.startDate.set(from);
    this.endDate.set(to);
    this.draftStartDate.set(from);
    this.draftEndDate.set(to);
    this.focusCalendarOnIso(from);
    this.selectedDateRange.set(label);
    this.dateMenuOpen.set(false);
  }

  applyCustomCalendar(): void {
    const start = this.draftStartDate();
    const end = this.draftEndDate() ?? start;
    const [from, to] = start <= end ? [start, end] : [end, start];
    this.selectedPreset.set('custom');
    this.startDate.set(from);
    this.endDate.set(to);
    this.selectedDateRange.set(this.formatRangeLabel(from, to));
    this.dateMenuOpen.set(false);
  }

  private focusCalendarOnIso(iso: string): void {
    const [y, m] = iso.split('-').map(Number);
    if (y && m) {
      this.calendarYear.set(y);
      this.calendarMonth.set(m - 1);
    }
  }

  private formatRangeLabel(startIso: string, endIso: string): string {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const parse = (iso: string) => {
      const [y, m, d] = iso.split('-').map(Number);
      return { y: y || 2026, m: (m || 1) - 1, d: d || 1 };
    };
    const s = parse(startIso);
    const e = parse(endIso || startIso);
    const sStr = `${months[s.m]} ${s.d}`;
    const eStr = `${months[e.m]} ${e.d}, ${e.y}`;
    if (startIso === endIso || !endIso) {
      return `${sStr}, ${s.y}`;
    }
    if (s.y !== e.y) {
      return `${sStr}, ${s.y} – ${eStr}`;
    }
    return `${sStr} – ${eStr}`;
  }

  ngOnInit(): void {
    const path = window.location.pathname;
    if (path.includes('work-queue')) {
      this.workQueueModalOpen.set(true);
    } else if (path.includes('alert-thresholds')) {
      this.router.navigate(['/alert-thresholds'], { queryParams: { from: 'dashboard' } });
    }

    this.route.queryParams.subscribe((params) => {
      if (params['modal'] === 'work-queue') {
        this.workQueueModalOpen.set(true);
      } else if (params['modal'] === 'alert-thresholds') {
        this.router.navigate(['/alert-thresholds'], { queryParams: { from: 'dashboard' } });
      } else if (params['modal'] === 'market-schedule-open') {
        this.openMarketSchedule('open');
      } else if (params['modal'] === 'market-schedule-close') {
        this.openMarketSchedule('close');
      } else if (params['modal'] === 'market-schedule') {
        this.openMarketSchedule(this.isMarketOpen() ? 'close' : 'open');
      } else if (params['modal'] === 'market-close') {
        this.onMarketToggleClick();
      }
    });
  }

  handleQuickAction(action?: 'workQueue'): void {
    if (action === 'workQueue') {
      this.workQueueModalOpen.set(true);
    }
  }

  onApprovalItemClick(item: ApprovalItem): void {
    if (item.id === '1') {
      this.router.navigate(['/approvals'], { queryParams: { from: 'dashboard' } });
    } else {
      this.workQueueModalOpen.set(true);
    }
  }

  setMarketControlMode(mode: 'listing' | 'ordering'): void {
    this.marketControlMode.set(mode);
  }

  toggleOrderReceivingPermission(): void {
    const next = !this.orderReceivingEnabled();
    this.orderReceivingEnabled.set(next);
    this.showToast(next ? 'Order receiving permission enabled' : 'Order receiving permission paused');
  }

  selectOrderRuleType(rule: 'extended' | 'early_close'): void {
    this.orderRuleType.set(rule);
    if (rule === 'early_close' && !this.earlyCloseTime()) {
      this.earlyCloseTime.set('05:00 PM');
    }
  }

  onExtendByChange(hours: number | string): void {
    this.extendByHours.set(Number(hours));
    this.orderRuleType.set('extended');
    this.showToast(`Order receiving extended by ${hours} ${Number(hours) === 1 ? 'Hour' : 'Hours'}`);
  }

  onEarlyCloseTimeChange(time: string): void {
    this.earlyCloseTime.set(time);
    if (time) {
      this.orderRuleType.set('early_close');
      this.showToast(`Early close set to ${time}`);
    }
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 2500);
  }

  onMarketToggleClick(): void {
    if (this.isMarketOpen()) {
      this.marketControlModalMode.set('confirm_close');
    } else {
      this.marketControlModalMode.set('confirm_open');
    }
    this.marketControlModalOpen.set(true);
  }

  openMarketSchedule(type: 'open' | 'close'): void {
    this.marketControlModalMode.set(type === 'open' ? 'schedule_open' : 'schedule_close');
    this.marketControlModalOpen.set(true);
  }

  onMarketStatusChanged(isOpen: boolean): void {
    this.isMarketOpen.set(isOpen);
    this.toastMessage.set(isOpen ? 'Market opened successfully!' : 'Market closed successfully!');
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 3000);
  }

  onScheduleSaved(event: MarketScheduleSavedEvent): void {
    const repeatLabel = event.repeat === 'One Time' ? 'One Time' : `Repeats ${event.repeat}`;
    const formatted = `${event.date} · ${event.time} · ${repeatLabel}`;
    this.schedules.update((items) =>
      items.map((item) =>
        item.type === event.type
          ? { ...item, time: formatted, status: 'Scheduled' }
          : item,
      ),
    );
    const label = event.type === 'open' ? 'Market Open' : 'Market Close';
    this.toastMessage.set(`${label} scheduled for ${event.date} at ${event.time}`);
    setTimeout(() => {
      this.toastMessage.set(null);
    }, 3000);
  }

  readonly kpis: readonly KpiItem[] = [
    {
      label: 'Total Admins',
      value: '38',
      sub: '5 roles active',
      subType: 'ok',
      iconType: 'neutral',
      icon: 'admin',
      link: '/workforce',
      queryParams: { view: 'staff_list', role: 'Admin', from: 'dashboard' },
    },
    { label: 'Total Farmers', value: '260', sub: '248 active', subType: 'ok', iconType: 'neutral', icon: 'farmer', link: '/farmers', queryParams: { from: 'dashboard' } },
    { label: 'Approvals Pending', value: '7', sub: 'Needs Super Admin', subType: 'warn', iconType: 'neutral', icon: 'inbox', link: '/approvals', queryParams: { from: 'dashboard' } },
    { label: 'Active Warehouses', value: '4', sub: 'of 5 zones', subType: 'neutral', iconType: 'info', icon: 'warehouse', link: '/warehouses', queryParams: { from: 'dashboard' } },
    { label: 'Platform Revenue', value: '₹18.4L', sub: '+9% MoM', subType: 'ok', iconType: 'neutral', icon: 'revenue', link: '/finance/revenue', queryParams: { from: 'dashboard' } },
    { label: 'Open Disputes', value: '5', sub: '2 escalated', subType: 'err', iconType: 'err', icon: 'dispute', link: '/customers', queryParams: { view: 'disputes', from: 'dashboard' } },
  ];

  readonly approvals: readonly ApprovalItem[] = [
    {
      id: '1',
      title: 'Farmer payout > ₹10,000 · escalated by TOHFA Admin',
      source: 'Finance',
      wait: '6h waiting',
      waitType: 'amber',
      icon: 'payout',
    },
    {
      id: '2',
      title: 'High-value inter-warehouse transfer · Ooty → Coonoor',
      source: 'Warehouse',
      wait: '2h waiting',
      waitType: 'blue',
      icon: 'transfer',
    },
    {
      id: '3',
      title: 'Warehouse admin promotion · Priya Nair → Main Admin',
      source: 'Staff',
      wait: '1d waiting',
      waitType: 'tint',
      icon: 'promo',
    },
    {
      id: '4',
      title: 'Stock adjustment · Kotagiri Sub, -42 kg Carrot',
      source: 'Inventory',
      wait: '11h waiting',
      waitType: 'red',
      icon: 'stock',
    },
    {
      id: '5',
      title: 'Farmer application · 3 awaiting final review',
      source: 'Farmers',
      wait: '4h waiting',
      waitType: 'amber',
      icon: 'farmer',
    },
  ];

  readonly zones: readonly ZoneHealthItem[] = [
    { zone: 'Ooty Zone', farmers: 92, status: 'Healthy', statusType: 'ok' },
    { zone: 'Coonoor Zone', farmers: 64, status: 'Healthy', statusType: 'ok' },
    { zone: 'Kotagiri Zone', farmers: 41, status: '1 discrepancy', statusType: 'warn' },
    { zone: 'Gudalur Zone', farmers: 29, status: 'Healthy', statusType: 'ok' },
    { zone: 'Kundah Zone', farmers: 22, status: 'Inactive', statusType: 'neutral' },
  ];

  readonly activities: readonly ActivityItem[] = [
    {
      lead: 'Farmer payout of ₹14,200 approved',
      detail: 'escalated from TOHFA Admin',
      meta: 'by Demo Super Admin · 10:20 AM',
      badge: 'Approved',
      badgeType: 'ok',
      dotColor: '#1E8E5A',
    },
    {
      lead: 'New TOHFA Admin account created',
      detail: 'demo.ta02@tohfa.org',
      meta: '09:48 AM',
      badge: 'Created',
      badgeType: 'info',
      dotColor: '#2C6FB0',
    },
    {
      lead: 'Inter-warehouse transfer approved',
      detail: 'Ooty Main → Coonoor Sub, 480 kg',
      meta: 'by Demo Super Admin · 09:20 AM',
      badge: 'Approved',
      badgeType: 'ok',
      dotColor: '#1E8E5A',
    },
    {
      lead: 'Fair price ceiling updated',
      detail: 'Tomato, platform-wide',
      meta: '08:55 AM',
      dotColor: '#8A4E15',
    },
    {
      lead: 'Stock adjustment submitted for approval',
      detail: 'Kotagiri Sub, -42 kg Carrot',
      meta: '08:30 AM',
      badge: 'Pending',
      badgeType: 'warn',
      dotColor: '#C98A02',
    },
    {
      lead: 'Dispute escalated to Super Admin',
      detail: "Listing auto-routed from Farmer Admin's own listing",
      meta: '08:05 AM',
      badge: 'Escalated',
      badgeType: 'err',
      dotColor: '#B3261E',
    },
  ];

  readonly schedules = signal<readonly ScheduleItem[]>([
    { name: 'Auto Opens', time: 'Nov 19, 2026 · 6:00 AM · Repeats Daily', type: 'open', status: 'Scheduled' },
    { name: 'Auto Closes', time: 'Nov 19, 2026 · 9:00 PM · Repeats Daily', type: 'close', status: 'Scheduled' },
  ]);

  readonly quickActions: readonly QuickAction[] = [
    { label: 'Configure Allocation', icon: 'donut', link: '/allocations/split', queryParams: { from: 'dashboard' } },
    { label: 'Approval Inbox', icon: 'inbox', link: '/approvals', queryParams: { from: 'dashboard' } },
    { label: 'Manage Transfers', icon: 'sync', link: '/transfers', queryParams: { from: 'dashboard' } },
    { label: 'Work Queue', icon: 'work', action: 'workQueue' },
    { label: 'Create Staff', icon: 'person_add', link: '/workforce', queryParams: { view: 'create_staff', step: 1, from: 'dashboard' } },
    { label: 'Alert Thresholds', icon: 'tune', link: '/alert-thresholds', queryParams: { from: 'dashboard' } },
    { label: 'Fair Prices', icon: 'tag', link: '/pricing', queryParams: { tab: 'fair-prices', from: 'dashboard' } },
    { label: 'Manage Retail Prices', icon: 'cash', link: '/pricing', queryParams: { tab: 'retail-prices', from: 'dashboard' } },
    { label: 'Add Warehouse', icon: 'warehouse', link: '/warehouses/new', queryParams: { from: 'dashboard' } },
    { label: 'Add Expense', icon: 'add', link: '/finance/expenses', queryParams: { add: '1', from: 'dashboard' } },
    { label: 'Receive Goods', icon: 'goods', link: '/goods-receipts', queryParams: { action: 'receive', from: 'dashboard' } },
    { label: 'Create Order', icon: 'create_order', link: '/purchases', queryParams: { view: 'new_sale', from: 'dashboard' } },
    { label: 'Produce list', icon: 'list', link: '/listings', queryParams: { view: 'product_listings', from: 'dashboard' } },
    { label: 'Cash Top-Up', icon: 'cash', link: '/wallet/cash-topup', queryParams: { from: 'dashboard' } },
    { label: 'View Orders', icon: 'orders', link: '/purchases', queryParams: { view: 'orders', tab: 'All', from: 'dashboard' } },
  ];
}
