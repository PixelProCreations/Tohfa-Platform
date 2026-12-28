/**
 * Approvals Inbox (SA-M2-S04), aligned with the Super Admin mobile screen
 * (Dev: apps/mobile/src/roles/admin/screens/dashboard/ApprovalsInboxScreen.tsx),
 * which is the source of truth for this module.
 *
 * One list over every kind of item a Super Admin decides: high-value transfers,
 * admin promotions, stock adjustments, farmer applications and produce listings.
 * There is deliberately no payout kind: the API has no payout list endpoint (only
 * create and approve), so mobile cannot show escalated payouts here and neither do we.
 *
 * Rows come from five live list endpoints (see approvals.service.ts); the mapping,
 * gating and failure isolation are in approvals.logic.ts, copied from mobile.
 *
 * Presentation is web-specific (apps/admin-web/CLAUDE.md "do not simply scale up the
 * mobile layout"): the mobile count pill that cycles kinds is shown here as a visible
 * row of filter chips driving the same `selectedFilter` state, and rows sit in a
 * responsive card grid. Data, text and behaviour are unchanged from mobile.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, type OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Subscription } from 'rxjs';
import { ApprovalsService } from './approvals.service';
import { TYPE_LABEL, matchesSearch, type ApprovalItem, type ApprovalType } from './approvals.logic';

export type { ApprovalItem, ApprovalTone, ApprovalType } from './approvals.logic';
export { matchesSearch } from './approvals.logic';

type FilterKey = 'All' | ApprovalType;

/** Visual age band of the "Waiting …" text. Presentation only; it decides nothing. */
type AgeTone = 'fresh' | 'aging' | 'stale';

interface FilterChip {
  key: FilterKey;
  label: string;
  count: number;
}

interface ApprovalRow {
  item: ApprovalItem;
  /** The meta line before " · Waiting …" (e.g. "Submitted 27 Aug 2026"), or the whole meta. */
  lead: string;
  /** "Waiting 3 days" exactly as the logic produced it, or null when the meta has none. */
  waiting: string | null;
  ageTone: AgeTone;
  routed: boolean;
}

const WAITING_SEP = ' · Waiting ';
/**
 * Age bands for colouring the waiting chip. These are a visual emphasis, not a business
 * threshold (nothing is escalated or blocked by them), so they live with the view rather
 * than in system_config. Values in hours.
 */
const AGING_FROM_HOURS = 3 * 24;
const STALE_FROM_HOURS = 7 * 24;
const WAITING_RE = /^(\d+)\s+(hour|hours|day|days)$/;

/** Parses the logic's own "N days" / "N hours" / "under 1 hour" text; neutral when unreadable. */
function ageToneOf(waitingValue: string): AgeTone {
  const match = WAITING_RE.exec(waitingValue.trim());
  if (match === null) return 'fresh';
  const n = Number(match[1]);
  const hours = match[2]!.startsWith('day') ? n * 24 : n;
  if (!Number.isFinite(hours)) return 'fresh';
  if (hours >= STALE_FROM_HOURS) return 'stale';
  if (hours >= AGING_FROM_HOURS) return 'aging';
  return 'fresh';
}

function toRow(item: ApprovalItem): ApprovalRow {
  const at = item.meta.lastIndexOf(WAITING_SEP);
  const routed = item.type === 'listing' && item.statusText.startsWith('Routed');
  if (at < 0) return { item, lead: item.meta, waiting: null, ageTone: 'fresh', routed };
  const value = item.meta.slice(at + WAITING_SEP.length);
  return {
    item,
    lead: item.meta.slice(0, at),
    waiting: `Waiting ${value}`,
    ageTone: ageToneOf(value),
    routed,
  };
}

@Component({
  selector: 'tohfa-approvals-inbox',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
        max-width: none;
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink);
        padding-bottom: var(--space-24);
      }

      * {
        box-sizing: border-box;
      }

      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      /* ── Header ─────────────────────────────────────────────── */

      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        margin-bottom: var(--space-16);
        gap: var(--space-14);
      }

      .page-title-wrap {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }

      .page-title-chip {
        width: 44px;
        height: 44px;
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
        color: var(--tohfa-amber);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .page-title {
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold, 800);
        color: var(--tohfa-ink);
        margin: 0;
        line-height: 1.2;
      }

      .page-subtitle {
        margin: 2px 0 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      .header-actions {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        flex-wrap: wrap;
      }

      .view-switch {
        display: inline-flex;
        align-items: center;
        padding: 3px;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-tab);
        gap: 2px;
      }

      .view-btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 30px;
        padding: 0 11px;
        border: none;
        border-radius: 7px;
        background: transparent;
        color: var(--tohfa-slate);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
        transition: background 0.15s ease, color 0.15s ease;
      }

      .view-btn:hover {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
      }

      .view-btn.active {
        background: var(--tohfa-amber);
        color: #ffffff;
      }

      .refresh-btn,
      .back-dash-btn {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        height: 36px;
        padding: 0 var(--space-14);
        border-radius: var(--r-tab);
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        text-decoration: none;
        white-space: nowrap;
        cursor: pointer;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }

      .refresh-btn:hover,
      .back-dash-btn:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
        text-decoration: none;
      }

      /* ── Pastel KPI Strip ──────────────────────────────────── */

      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-12);
        margin-bottom: var(--space-16);
      }

      .kpi-card {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: 15px 16px;
        border-radius: var(--r-card);
        border: 1px solid transparent;
        text-align: left;
        font-family: var(--font, 'Poppins', sans-serif);
        cursor: pointer;
        transition: transform 0.12s ease, box-shadow 0.15s ease, border-color 0.15s ease;
      }

      .kpi-card:hover {
        transform: translateY(-1px);
      }

      .kpi-card.static {
        cursor: default;
      }

      .kpi-card.static:hover {
        transform: none;
      }

      .kpi-card.tone-amber {
        background: #fdf6e9;
        border-color: #f3dfb8;
      }

      .kpi-card.tone-green {
        background: #e9f8ef;
        border-color: #c5ebd4;
      }

      .kpi-card.tone-blue {
        background: #eaf3fd;
        border-color: #c5defa;
      }

      .kpi-card.tone-rose {
        background: #fdeeee;
        border-color: #f6cbcb;
      }

      .kpi-card.active {
        box-shadow: 0 0 0 2px rgba(228, 137, 50, 0.35);
      }

      .kpi-icon-wrap {
        width: 38px;
        height: 38px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.72);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .tone-amber .kpi-icon-wrap,
      .tone-amber .kpi-val {
        color: #c97420;
      }

      .tone-green .kpi-icon-wrap,
      .tone-green .kpi-val {
        color: #167a4b;
      }

      .tone-blue .kpi-icon-wrap,
      .tone-blue .kpi-val {
        color: #1d5fb8;
      }

      .tone-rose .kpi-icon-wrap,
      .tone-rose .kpi-val {
        color: #b3261e;
      }

      .kpi-label {
        display: block;
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        margin-bottom: 2px;
      }

      .kpi-val {
        display: block;
        font-size: 22px;
        font-weight: var(--fw-xbold, 800);
        line-height: 1.15;
      }

      /* ── Toolbar: filter chips + search on one bar ─────────── */

      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-12);
        padding: var(--space-12) var(--space-14);
        margin-bottom: var(--space-14);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
      }

      .search-group {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        flex: 0 1 340px;
        min-width: 240px;
      }

      .search-box {
        position: relative;
        display: flex;
        align-items: center;
        flex: 1 1 auto;
      }

      .search-icon {
        position: absolute;
        left: var(--space-12);
        pointer-events: none;
        color: var(--tohfa-muted);
      }

      .search-input {
        width: 100%;
        height: 38px;
        background: var(--tohfa-page);
        border: var(--border-input);
        border-radius: var(--r-tab);
        padding: 0 var(--space-12) 0 36px;
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-body);
        color: var(--tohfa-ink);
        outline: none;
        transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
      }

      .search-input::placeholder {
        color: var(--tohfa-muted);
      }

      .search-input:focus {
        background: var(--tohfa-surface);
        border-color: var(--tohfa-amber);
      }

      .search-input:focus-visible {
        box-shadow: var(--tohfa-focus-ring);
      }

      .reset-btn {
        height: 38px;
        padding: 0 12px;
        border-radius: var(--r-tab);
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
        white-space: nowrap;
      }

      .reset-btn:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }

      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
        flex: 1 1 auto;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .chip {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        height: 36px;
        padding: 0 var(--space-10) 0 var(--space-12);
        border-radius: var(--r-tab);
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
      }

      .chip:hover {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber-border-alt2);
        color: var(--tohfa-brown);
      }

      .chip:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

      .chip-count {
        min-width: 22px;
        height: 20px;
        padding: 0 var(--space-6);
        border-radius: var(--r-pill);
        background: var(--tohfa-divider);
        color: var(--tohfa-slate);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .chip[aria-pressed='true'] {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: #ffffff;
        font-weight: var(--fw-semi);
      }

      .chip[aria-pressed='true'] .chip-count {
        background: rgba(255, 255, 255, 0.25);
        color: #ffffff;
      }

      /* ── Banner (partial failure) ───────────────────────────── */

      .banner {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        padding: var(--space-10) var(--space-12) var(--space-10) var(--space-14);
        margin-bottom: var(--space-14);
        border-radius: var(--r-md);
        border: 1px solid var(--err-bd);
        background: var(--tohfa-error-light);
        color: var(--tohfa-error);
        font-size: var(--fs-body);
        font-weight: var(--fw-medium);
      }

      .banner-text {
        flex: 1 1 auto;
      }

      .retry-btn {
        height: 30px;
        padding: 0 var(--space-14);
        border-radius: var(--r-sm);
        border: 1px solid var(--err-bd);
        background: var(--tohfa-surface);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--tohfa-error);
        cursor: pointer;
        transition: border-color 0.15s ease;
      }

      .retry-btn:hover {
        border-color: var(--tohfa-error);
      }

      .retry-btn:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

      /* ── Structured Table View ──────────────────────────────── */

      .table-card {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
      }

      .table-scroll {
        width: 100%;
        overflow-x: auto;
      }

      .approvals-table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--fs-cell);
      }

      .approvals-table thead th {
        background: #faf6ef;
        color: var(--tohfa-brown);
        font-size: 11px;
        font-weight: var(--fw-bold);
        letter-spacing: 0.4px;
        text-transform: uppercase;
        text-align: left;
        padding: 12px 16px;
        border-bottom: var(--border-divider);
        white-space: nowrap;
      }

      .approvals-table tbody td {
        padding: 13px 16px;
        border-bottom: var(--border-divider);
        vertical-align: middle;
        color: var(--tohfa-ink);
      }

      .approvals-table tbody tr:last-child td {
        border-bottom: none;
      }

      .approvals-table tbody tr:hover td {
        background: #fdfaf5;
      }

      .row-num {
        color: var(--tohfa-slate);
        font-weight: var(--fw-semi);
        width: 44px;
      }

      .type-cell {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        white-space: nowrap;
      }

      .type-chip.sm {
        width: 32px;
        height: 32px;
        border-radius: 8px;
      }

      .type-label {
        font-weight: var(--fw-semi);
        color: var(--tohfa-ink);
        font-size: var(--fs-dense);
      }

      .req-title {
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        line-height: 1.35;
      }

      .meta-date {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
        white-space: nowrap;
      }

      .review-link {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 32px;
        padding: 0 12px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-amber);
        background: #ffffff;
        color: var(--tohfa-brown);
        font-size: 12px;
        font-weight: var(--fw-semi);
        text-decoration: none;
        white-space: nowrap;
        transition: background 0.15s ease, color 0.15s ease;
      }

      .review-link:hover {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        text-decoration: none;
      }

      .table-footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 12px 16px;
        border-top: var(--border-divider);
        background: var(--tohfa-surface);
        flex-wrap: wrap;
      }

      .table-count {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
        font-weight: var(--fw-semi);
      }

      .pager {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .page-btn {
        min-width: 30px;
        height: 30px;
        padding: 0 8px;
        border-radius: 8px;
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font, 'Poppins', sans-serif);
        font-size: 12px;
        font-weight: var(--fw-semi);
        cursor: pointer;
      }

      .page-btn:hover:not(:disabled) {
        background: var(--tohfa-page);
        border-color: var(--tohfa-amber);
      }

      .page-btn.active {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: #ffffff;
      }

      .page-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }

      /* ── Card grid ──────────────────────────────────────────── */

      .approvals-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }

      /* Cards are intentionally static (no hover lift, no pointer): they are not
         clickable, matching mobile where these five kinds have no detail screen. */
      .approval-card {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        min-width: 0;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        padding: var(--space-16);
        box-shadow: var(--shadow-card);
      }

      .card-head {
        display: flex;
        align-items: flex-start;
        gap: var(--space-12);
      }

      .type-chip {
        width: 38px;
        height: 38px;
        border-radius: var(--r-md);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        border: 1px solid transparent;
      }

      /* One hue per kind, all from the status families in theme.css. */
      .type-chip.t-transfer {
        background: var(--info-bg);
        border-color: var(--info-bd);
        color: var(--info);
      }

      .type-chip.t-promotion {
        background: var(--purple-bg);
        border-color: var(--purple-bd);
        color: var(--purple);
      }

      .type-chip.t-stock {
        background: var(--neutral-status-bg);
        border-color: var(--neutral-status-bd);
        color: var(--tohfa-brown);
      }

      .type-chip.t-farmer_application {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
        color: var(--ok);
      }

      .type-chip.t-listing {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber-border);
        color: var(--tohfa-amber-active);
      }

      .card-heading {
        flex: 1 1 auto;
        min-width: 0;
      }

      .card-eyebrow {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-6) var(--space-8);
        margin-bottom: var(--space-4);
      }

      .card-category {
        font-size: var(--fs-label);
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-slate);
        text-transform: uppercase;
        letter-spacing: 0.5px;
      }

      .card-title {
        font-size: var(--fs-card);
        font-weight: var(--fw-semi, 600);
        color: var(--tohfa-ink);
        line-height: 1.4;
        overflow-wrap: anywhere;
      }

      .status-pill {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: 2px var(--space-8);
        border-radius: var(--r-pill);
        border: 1px solid transparent;
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold, 700);
        line-height: 1.5;
        white-space: nowrap;
      }

      .status-pill.warning {
        background: var(--warn-bg);
        border-color: var(--warn-bd);
        color: var(--tohfa-brown);
      }

      .status-pill.info {
        background: var(--info-bg);
        border-color: var(--info-bd);
        color: var(--info);
      }

      .status-pill.danger {
        background: var(--err-bg);
        border-color: var(--err-bd);
        color: var(--err);
      }

      .status-pill.success {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
        color: var(--ok);
      }

      /* Routed listings are a different situation from "pending" (the owner cannot
         approve their own listing), so they get a dashed outline and an arrow. */
      .status-pill.routed {
        background: var(--tohfa-surface);
        border: 1px dashed var(--tohfa-strong-border);
        color: var(--tohfa-slate);
      }

      .card-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: var(--space-8);
        padding-top: var(--space-10);
        margin-top: auto;
        border-top: var(--border-divider);
      }

      .card-meta {
        min-width: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
        overflow-wrap: anywhere;
      }

      .waiting {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding: 2px var(--space-8);
        border-radius: var(--r-pill);
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
        white-space: nowrap;
        background: var(--neutral-status-bg);
        color: var(--neutral-status);
      }

      .waiting.aging {
        background: var(--warn-bg);
        color: var(--tohfa-amber-active);
      }

      .waiting.stale {
        background: var(--err-bg);
        color: var(--err);
      }

      /* ── Loading / empty ────────────────────────────────────── */

      .status-line {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin-bottom: var(--space-12);
        font-size: var(--fs-body);
        color: var(--tohfa-slate);
      }

      .spinner {
        width: 14px;
        height: 14px;
        border-radius: var(--r-circle);
        border: 2px solid var(--tohfa-amber-border);
        border-top-color: var(--tohfa-amber);
        animation: spin 0.8s linear infinite;
      }

      .skeleton-card {
        height: 132px;
        border-radius: var(--r-card);
        border: var(--border-card);
        background: linear-gradient(
          90deg,
          var(--tohfa-surface) 0%,
          var(--tohfa-divider) 50%,
          var(--tohfa-surface) 100%
        );
        background-size: 200% 100%;
        animation: shimmer 1.4s ease-in-out infinite;
      }

      .empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-32) var(--space-24);
        background: var(--tohfa-surface);
        border: 1px dashed var(--tohfa-strong-border);
        border-radius: var(--r-card);
        font-size: var(--fs-body);
        color: var(--tohfa-slate);
        text-align: center;
      }

      .empty-icon {
        width: 52px;
        height: 52px;
        border-radius: var(--r-circle);
        background: var(--ok-bg);
        color: var(--ok);
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }

      @keyframes shimmer {
        from {
          background-position: 100% 0;
        }
        to {
          background-position: -100% 0;
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .spinner,
        .skeleton-card {
          animation: none;
        }
        .chip,
        .search-input,
        .back-dash-btn,
        .retry-btn {
          transition: none;
        }
      }

      @media (max-width: 1100px) {
        .kpi-grid {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
        .search-group {
          flex: 1 1 100%;
        }
      }

      @media (max-width: 640px) {
        .kpi-grid {
          grid-template-columns: 1fr;
        }
        .approvals-grid {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <div class="page-header">
      <div class="page-title-wrap">
        <span class="page-title-chip" aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="22 12 16 12 14 15 10 15 8 12 2 12"></polyline>
            <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"></path>
          </svg>
        </span>
        <div>
          <h1 class="page-title">Approvals Inbox</h1>
          <p class="page-subtitle" aria-live="polite">
            Review pending approvals across farmers, listings, stock &amp; transfers · {{ countLabel() }}
          </p>
        </div>
      </div>

      <div class="header-actions">
        <a *ngIf="fromDashboard()" routerLink="/dashboard" class="back-dash-btn">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6"></path>
          </svg>
          <span>Back to Dashboard</span>
        </a>

        <div class="view-switch" role="group" aria-label="Layout view">
          <button
            type="button"
            class="view-btn"
            [class.active]="viewMode() === 'table'"
            (click)="viewMode.set('table')"
          >
            <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">table_rows</span>
            <span>Table</span>
          </button>
          <button
            type="button"
            class="view-btn"
            [class.active]="viewMode() === 'cards'"
            (click)="viewMode.set('cards')"
          >
            <span class="material-symbols-outlined" style="font-size: 16px;" aria-hidden="true">grid_view</span>
            <span>Cards</span>
          </button>
        </div>

        <button type="button" class="refresh-btn" (click)="reload()">
          <span class="material-symbols-outlined" style="font-size: 17px;" aria-hidden="true">refresh</span>
          <span>Refresh</span>
        </button>
      </div>
    </div>

    <!-- 4 Pastel KPI Summary Cards -->
    <div class="kpi-grid">
      <button
        type="button"
        class="kpi-card tone-amber"
        [class.active]="selectedFilter() === 'All'"
        (click)="selectFilter('All')"
      >
        <span class="kpi-icon-wrap" aria-hidden="true">
          <span class="material-symbols-outlined">inbox</span>
        </span>
        <span>
          <span class="kpi-label">Total Pending</span>
          <span class="kpi-val">{{ items().length }}</span>
        </span>
      </button>

      <button
        type="button"
        class="kpi-card tone-green"
        [class.active]="selectedFilter() === 'farmer_application'"
        (click)="selectFilter('farmer_application')"
      >
        <span class="kpi-icon-wrap" aria-hidden="true">
          <span class="material-symbols-outlined">assignment_ind</span>
        </span>
        <span>
          <span class="kpi-label">Farmer Applications</span>
          <span class="kpi-val">{{ countByType('farmer_application') }}</span>
        </span>
      </button>

      <button
        type="button"
        class="kpi-card tone-blue"
        [class.active]="selectedFilter() === 'listing'"
        (click)="selectFilter('listing')"
      >
        <span class="kpi-icon-wrap" aria-hidden="true">
          <span class="material-symbols-outlined">eco</span>
        </span>
        <span>
          <span class="kpi-label">Produce Listings</span>
          <span class="kpi-val">{{ countByType('listing') }}</span>
        </span>
      </button>

      <div class="kpi-card tone-rose static">
        <span class="kpi-icon-wrap" aria-hidden="true">
          <span class="material-symbols-outlined">schedule</span>
        </span>
        <span>
          <span class="kpi-label">Waiting 7+ Days</span>
          <span class="kpi-val">{{ overdueCount() }}</span>
        </span>
      </div>
    </div>

    <div class="toolbar">
      <ul class="chips" aria-label="Filter by type">
        <li *ngFor="let chip of filterChips(); trackBy: trackChip">
          <button
            type="button"
            class="chip"
            [attr.aria-pressed]="selectedFilter() === chip.key"
            [attr.aria-label]="chip.label + ' (' + chip.count + ')'"
            (click)="selectFilter(chip.key)"
          >
            <span>{{ chip.label }}</span>
            <span class="chip-count" aria-hidden="true">{{ chip.count }}</span>
          </button>
        </li>
      </ul>

      <div class="search-group">
        <div class="search-box">
          <svg class="search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="search"
            class="search-input"
            placeholder="Search approvals..."
            aria-label="Search approvals"
            [ngModel]="searchQuery()"
            (ngModelChange)="onSearchChange($event)"
          />
        </div>

        <button
          *ngIf="selectedFilter() !== 'All' || searchQuery().trim().length > 0"
          type="button"
          class="reset-btn"
          (click)="resetFilters()"
        >
          Reset
        </button>
      </div>
    </div>

    <!-- Same three states as mobile: the error banner sits above whatever rows the
         other sources returned, so one failing kind never hides the rest. -->
    <div class="banner" role="alert" *ngIf="hasError()">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
      </svg>
      <span class="banner-text">Some approvals could not be loaded.</span>
      <button type="button" class="retry-btn" (click)="reload()">Retry</button>
    </div>

    <ng-container *ngIf="loading() && items().length === 0">
      <div class="status-line" role="status">
        <span class="spinner" aria-hidden="true"></span>
        <span>Loading approvals...</span>
      </div>
      <div class="approvals-grid" aria-hidden="true">
        <div class="skeleton-card" *ngFor="let s of skeletons"></div>
      </div>
    </ng-container>

    <div class="empty-state" role="status" *ngIf="!loading() && filteredItems().length === 0">
      <span class="empty-icon" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
          <polyline points="22 4 12 14.01 9 11.01"></polyline>
        </svg>
      </span>
      <span>Nothing is waiting for your approval.</span>
    </div>

    <!-- Structured Table View (default) -->
    <div class="table-card" *ngIf="rows().length > 0 && viewMode() === 'table'">
      <div class="table-scroll">
        <table class="approvals-table" aria-label="Approvals">
          <thead>
            <tr>
              <th>#</th>
              <th>Type</th>
              <th>Request / Subject</th>
              <th>Submitted</th>
              <th>Waiting</th>
              <th>Status</th>
              <th style="text-align: right;">Action</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let row of paginatedRows(); let idx = index; trackBy: trackRow">
              <td class="row-num">{{ (currentPage() - 1) * pageSize + idx + 1 }}</td>
              <td>
                <div class="type-cell">
                  <span class="type-chip sm" [ngClass]="'t-' + row.item.type" aria-hidden="true" [ngSwitch]="row.item.type">
                    <svg *ngSwitchCase="'transfer'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M8 3 4 7l4 4"></path><path d="M4 7h16"></path><path d="m16 21 4-4-4-4"></path><path d="M20 17H4"></path>
                    </svg>
                    <svg *ngSwitchCase="'promotion'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle>
                      <line x1="19" y1="8" x2="19" y2="14"></line><line x1="22" y1="11" x2="16" y2="11"></line>
                    </svg>
                    <svg *ngSwitchCase="'stock'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                      <polyline points="3.29 7 12 12 20.71 7"></polyline><line x1="12" y1="22" x2="12" y2="12"></line>
                    </svg>
                    <svg *ngSwitchCase="'farmer_application'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <rect x="8" y="2" width="8" height="4" rx="1"></rect>
                      <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
                      <path d="m9 14 2 2 4-4"></path>
                    </svg>
                    <svg *ngSwitchCase="'listing'" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M7 20h10"></path><path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
                      <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"></path>
                      <path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"></path>
                    </svg>
                  </span>
                  <span class="type-label">{{ TYPE_LABEL[row.item.type] }}</span>
                </div>
              </td>
              <td>
                <span class="req-title">{{ row.item.title }}</span>
              </td>
              <td>
                <span class="meta-date">
                  <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">calendar_today</span>
                  <span>{{ row.lead }}</span>
                </span>
              </td>
              <td>
                <span class="waiting" *ngIf="row.waiting" [ngClass]="row.ageTone">{{ row.waiting }}</span>
                <span *ngIf="!row.waiting" style="color: var(--tohfa-muted);">—</span>
              </td>
              <td>
                <span class="status-pill" [ngClass]="row.routed ? 'routed' : (row.item.statusTone ?? 'warning')">
                  {{ row.item.statusText }}
                </span>
              </td>
              <td style="text-align: right;">
                <a class="review-link" [routerLink]="reviewRoute(row.item)" [queryParams]="reviewParams(row.item)">
                  <span>Review</span>
                  <span class="material-symbols-outlined" style="font-size: 15px;" aria-hidden="true">arrow_forward</span>
                </a>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="table-footer">
        <span class="table-count">
          Showing {{ (currentPage() - 1) * pageSize + 1 }}–{{ Math.min(currentPage() * pageSize, rows().length) }} of {{ rows().length }} approvals
        </span>
        <div class="pager" *ngIf="totalPages() > 1">
          <button
            type="button"
            class="page-btn"
            [disabled]="currentPage() <= 1"
            (click)="currentPage.set(currentPage() - 1)"
          >
            &lt;
          </button>
          <button
            type="button"
            class="page-btn"
            *ngFor="let p of pageNumbers()"
            [class.active]="p === currentPage()"
            (click)="currentPage.set(p)"
          >
            {{ p }}
          </button>
          <button
            type="button"
            class="page-btn"
            [disabled]="currentPage() >= totalPages()"
            (click)="currentPage.set(currentPage() + 1)"
          >
            &gt;
          </button>
        </div>
      </div>
    </div>

    <!-- Card Grid View -->
    <ul class="approvals-grid" *ngIf="rows().length > 0 && viewMode() === 'cards'" aria-label="Approvals">
      <li class="approval-card" *ngFor="let row of rows(); trackBy: trackRow">
        <div class="card-head">
          <span class="type-chip" [ngClass]="'t-' + row.item.type" aria-hidden="true" [ngSwitch]="row.item.type">
            <svg *ngSwitchCase="'transfer'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M8 3 4 7l4 4"></path><path d="M4 7h16"></path><path d="m16 21 4-4-4-4"></path><path d="M20 17H4"></path>
            </svg>
            <svg *ngSwitchCase="'promotion'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle>
              <line x1="19" y1="8" x2="19" y2="14"></line><line x1="22" y1="11" x2="16" y2="11"></line>
            </svg>
            <svg *ngSwitchCase="'stock'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
              <polyline points="3.29 7 12 12 20.71 7"></polyline><line x1="12" y1="22" x2="12" y2="12"></line>
            </svg>
            <svg *ngSwitchCase="'farmer_application'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="8" y="2" width="8" height="4" rx="1"></rect>
              <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path>
              <path d="m9 14 2 2 4-4"></path>
            </svg>
            <svg *ngSwitchCase="'listing'" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M7 20h10"></path><path d="M10 20c5.5-2.5.8-6.4 3-10"></path>
              <path d="M9.5 9.4c1.1.8 1.8 2.2 2.3 3.7-2 .4-3.5.4-4.8-.3-1.2-.6-2.3-1.9-3-4.2 2.8-.5 4.4 0 5.5.8z"></path>
              <path d="M14.1 6a7 7 0 0 0-1.1 4c1.9-.1 3.3-.6 4.3-1.4 1-1 1.6-2.3 1.7-4.6-2.7.1-4 1-4.9 2z"></path>
            </svg>
          </span>

          <div class="card-heading">
            <div class="card-eyebrow">
              <span class="card-category">{{ row.item.category }}</span>
              <span class="status-pill" [ngClass]="row.routed ? 'routed' : (row.item.statusTone ?? 'warning')">
                <svg *ngIf="row.routed" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="15 10 20 15 15 20"></polyline><path d="M4 4v7a4 4 0 0 0 4 4h12"></path>
                </svg>
                {{ row.item.statusText }}
              </span>
            </div>
            <div class="card-title">{{ row.item.title }}</div>
          </div>
        </div>

        <div class="card-foot">
          <span class="card-meta">{{ row.lead }}</span>
          <div style="display: inline-flex; align-items: center; gap: 8px;">
            <span class="waiting" *ngIf="row.waiting" [ngClass]="row.ageTone">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>
              </svg>
              {{ row.waiting }}
            </span>
            <a class="review-link" [routerLink]="reviewRoute(row.item)" [queryParams]="reviewParams(row.item)">Review</a>
          </div>
        </div>
      </li>
    </ul>
  `,
})
export class ApprovalsInboxComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly approvals = inject(ApprovalsService);
  private readonly destroyRef = inject(DestroyRef);
  private request: Subscription | null = null;

  readonly Math = Math;
  readonly TYPE_LABEL = TYPE_LABEL;
  readonly pageSize = 10;

  readonly fromDashboard = signal(false);
  readonly viewMode = signal<'table' | 'cards'>('table');
  readonly currentPage = signal(1);

  /** True while the reads are in flight (mobile `isLoading`). */
  readonly loading = signal(true);
  /** True when any permitted kind failed to load (mobile `hasError`). */
  readonly hasError = signal(false);
  readonly items = signal<readonly ApprovalItem[]>([]);

  readonly searchQuery = signal('');
  readonly selectedFilter = signal<FilterKey>('All');

  /** Placeholder cards drawn while the first load is in flight. */
  readonly skeletons = [0, 1, 2, 3, 4, 5];

  readonly filteredItems = computed(() => {
    const filter = this.selectedFilter();
    const query = this.searchQuery();
    return this.items().filter((item) => (filter === 'All' || item.type === filter) && matchesSearch(item, query));
  });

  /** View model for the cards and table rows: the meta split into its lead and its "Waiting …" part. */
  readonly rows = computed(() => this.filteredItems().map(toRow));
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.rows().length / this.pageSize)));
  readonly paginatedRows = computed(() => {
    const page = Math.min(this.currentPage(), this.totalPages());
    const start = (page - 1) * this.pageSize;
    return this.rows().slice(start, start + this.pageSize);
  });
  readonly pageNumbers = computed(() => Array.from({ length: this.totalPages() }, (_, i) => i + 1));

  readonly overdueCount = computed(() =>
    this.items().filter((i) => toRow(i).ageTone === 'stale').length,
  );

  countByType(type: ApprovalType): number {
    return this.items().filter((i) => i.type === type).length;
  }

  reviewRoute(item: ApprovalItem): string[] {
    switch (item.type) {
      case 'farmer_application':
        return ['/farmer-applications', item.id];
      case 'listing':
        return ['/pricing'];
      case 'transfer':
        return ['/transfers'];
      case 'stock':
        return ['/inventory/stock'];
      case 'promotion':
        return ['/workforce'];
    }
  }

  /** A produce listing is decided in the Market & Pricing listing queue. */
  reviewParams(item: ApprovalItem): Record<string, string> | null {
    return item.type === 'listing' ? { tab: 'listings' } : null;
  }

  readonly countLabel = computed(() => {
    const filter = this.selectedFilter();
    const count = this.filteredItems().length;
    return filter === 'All' ? `All (${count})` : `${TYPE_LABEL[filter]} (${count})`;
  });

  /**
   * The same set of choices the mobile pill cycles through ("All" plus each kind that
   * currently has rows), shown at once. Counts honour the search so the active chip's
   * number always equals countLabel. A selected kind stays listed even if a reload
   * emptied it, so the active filter is never invisible.
   */
  readonly filterChips = computed<FilterChip[]>(() => {
    const query = this.searchQuery();
    const all = this.items();
    const kinds = Array.from(new Set(all.map((i) => i.type)));
    const selected = this.selectedFilter();
    if (selected !== 'All' && !kinds.includes(selected)) kinds.push(selected);
    const searched = all.filter((i) => matchesSearch(i, query));
    return [
      { key: 'All', label: 'All', count: searched.length },
      ...kinds.map((k) => ({ key: k, label: TYPE_LABEL[k], count: searched.filter((i) => i.type === k).length })),
    ];
  });

  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.fromDashboard.set(params.get('from') === 'dashboard');
      // The dashboard's "Produce list" opens the inbox on the pending produce listings.
      if (params.get('type') === 'listing') this.selectFilter('listing');
    });
    this.reload();
  }

  /** Chip click: sets the same filter state the mobile pill steps through. */
  selectFilter(key: FilterKey): void {
    this.selectedFilter.set(key);
    this.currentPage.set(1);
  }

  onSearchChange(value: string): void {
    this.searchQuery.set(value);
    this.currentPage.set(1);
  }

  resetFilters(): void {
    this.selectedFilter.set('All');
    this.searchQuery.set('');
    this.currentPage.set(1);
  }

  /** Mobile behaviour: the pill steps through "All" and each kind that currently has rows. */
  cycleFilter(): void {
    const kinds = Array.from(new Set(this.items().map((i) => i.type)));
    const order: FilterKey[] = ['All', ...kinds];
    const at = order.indexOf(this.selectedFilter());
    this.selectedFilter.set(order[(at + 1) % order.length] ?? 'All');
  }

  /** Loads (or, from Retry, re-loads) every permitted kind. A newer call cancels an older one. */
  reload(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.request = this.approvals
      .loadInbox()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        this.items.set(result.items);
        this.hasError.set(result.hasError);
        this.loading.set(false);
      });
  }

  trackItem(_index: number, item: ApprovalItem): string {
    return `${item.type}:${item.id}`;
  }

  trackRow(_index: number, row: ApprovalRow): string {
    return `${row.item.type}:${row.item.id}`;
  }

  trackChip(_index: number, chip: FilterChip): string {
    return chip.key;
  }
}
