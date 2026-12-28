/**
 * Farmers Management → Farmer Applications → Application Review (SA-M3-S016a/b, designs 55–58).
 *
 * Wired to the API through FarmerApplicationReviewService, behaving as the final Super Admin
 * mobile review does (Dev: screens/registration/AdminApplicationDetailScreen.tsx and detail/*):
 *
 *   GET  /v1/admin/farmer-applications/{id}                                  farmer.application.view
 *   POST …/documents/{documentKey}/review   verify / reject a document       farmer.application.verify_document (BR-215)
 *   POST …/locations/{locationId}/fmb-review verify / reject an FMB boundary  farmer.application.verify_fmb (BR-216)
 *   POST …/advance                          DOCS_REVIEW → FARM_VERIFICATION   farmer.application.advance (BR-214)
 *   POST …/request-info                     checklist + message              farmer.application.request_info (BR-217)
 *   POST …/notes                            review note                      farmer.application.add_note (BR-218)
 *   POST …/approve | …/reject               the decision                     farmer.application.approve + .reject
 *
 * Every mutation sends an Idempotency-Key (the service adds it) and, once the server answers,
 * the application is re-read so the screen shows the server's state, never a local guess.
 * Pure mapping and gate wording live in farmer-applications.logic.ts.
 *
 * Layout (from the server's status and `reviewGates`):
 *   'pending'  undecided, not yet approvable                (design 55/56)
 *   'ready'    FARM_VERIFICATION with the approval gate met  (design 57)
 *   'decided'  APPROVED or REJECTED                          (design 58)
 *
 * Not drawn, because the mobile flow has no equivalent: Schedule Audit and View Audit Schedule
 * (audit is a separate flow, owner decision 2026-11-25), and the design's ON_HOLD / audit stages.
 * Permissions gate each control as a courtesy; the API re-checks every call.
 */
import { CommonModule, formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { DialogFocusDirective } from '../farmers/dialog-focus.directive';
import { FarmersService } from '../farmers/farmers.service';
import {
  FarmerApplicationReviewService,
  type InfoRequestItem,
  type RejectReasonCode,
} from './farmer-application-review.service';
import { APPLICATION_REVIEW_STRINGS as S } from './farmer-application-review.strings';
import {
  APPROVE_NOTE_MAX,
  FMB_VIEW_H,
  FMB_VIEW_W,
  INFO_MESSAGE_MAX,
  INFO_MESSAGE_MIN,
  INFO_REQUEST_OPTIONS,
  REASON_MAX,
  REJECT_REASONS,
  REVIEW_NOTE_MAX,
  STATE_PILL,
  applicationAccess,
  applicationErrorMessage,
  isNotFound,
  isReviewable,
  isUndecided,
  requestInfoBody,
  requiredDocState,
  reviewLayout,
  statusLabel,
  statusTone,
  toApplicationReview,
  validateReason,
  validateRequestInfo,
  type ApplicationReviewVm,
  type HistoryVm,
  type Pill,
  type ReviewDocRowVm,
  type ReviewLayout,
  type ReviewLocationVm,
  type Tone,
} from './farmer-applications.logic';

interface RequirementVm {
  label: string;
  pill: Pill;
}

/** What the review-reject dialog is rejecting. */
type ReviewRejectTarget =
  | { kind: 'doc'; key: string; title: string }
  | { kind: 'fmb'; key: string; title: string };

/** The preview dialog's content, captured when it opens. */
interface PreviewVm {
  kind: 'doc' | 'fmb';
  /** documentKey or locationId. */
  key: string;
  title: string;
  icon: string;
  pill: Pill;
  detailLabel: string;
  details: string;
  extraLabel: string | null;
  extraValue: string | null;
  fileUrl: string | null;
  polygon: string | null;
  canVerify: boolean;
}

function fmtDate(value: string | null | undefined): string {
  return value ? formatDate(value, 'dd MMM yyyy', 'en-US', 'UTC') : S.DASH;
}

function fmtStamp(value: string): string {
  return formatDate(value, 'd MMM yyyy, HH:mm', 'en-US', 'UTC');
}

@Component({
  selector: 'tohfa-farmer-application-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DialogFocusDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .material-symbols-outlined {
        font-size: var(--icon-btn);
      }
      .back {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        min-height: 34px;
        margin-bottom: var(--space-12);
        padding: 4px 12px;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-pill);
        background: var(--tohfa-surface);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-bold);
      }
      .page-sub {
        margin: var(--space-4) 0 var(--space-18);
        font-size: var(--fs-body);
        color: var(--tohfa-slate);
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip: rect(0 0 0 0);
        white-space: nowrap;
      }
      .muted {
        color: var(--tohfa-muted);
      }

      /* ---------- Header card ---------- */
      .head-card {
        display: flex;
        align-items: center;
        gap: var(--space-16);
        flex-wrap: wrap;
        margin-bottom: var(--space-16);
      }
      .avatar {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 52px;
        height: 52px;
        flex: none;
        border-radius: var(--r-circle);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-page);
        font-weight: var(--fw-bold);
      }
      .who {
        flex: 1 1 220px;
        min-width: 0;
      }
      .who h2 {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-bold);
      }
      .app-id {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        margin-top: var(--space-4);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .icon-btn {
        display: inline-flex;
        padding: 2px;
        border: none;
        border-radius: var(--r-xs);
        background: transparent;
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .icon-btn .material-symbols-outlined {
        font-size: var(--icon-row-action);
      }
      .icon-btn:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .head-blocks {
        display: flex;
        align-items: center;
        gap: var(--space-24);
        flex-wrap: wrap;
      }
      .hb {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-6);
        margin: 0;
      }
      .hb dt {
        font-size: var(--fs-label);
        color: var(--tohfa-muted);
      }
      .hb dd {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        margin: 0;
        font-size: var(--fs-body);
        font-weight: var(--fw-bold);
      }
      .hb dd .material-symbols-outlined {
        font-size: var(--icon-row-action);
        color: var(--tohfa-slate);
      }
      .leaf {
        color: var(--ok);
      }
      .hb dd .leaf .material-symbols-outlined,
      .leaf .material-symbols-outlined {
        color: var(--ok);
      }
      .state-block {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        padding: var(--space-10) var(--space-16);
        border-radius: var(--r-sm);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .state-block small {
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
      }
      .state-block .row {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
      }
      .state-success {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .state-danger {
        background: var(--err-bg);
        color: var(--err);
      }
      .dot::before {
        content: '•';
        margin-right: var(--space-4);
      }

      /* ---------- Grid & cards ---------- */
      .cols {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: var(--space-16);
        align-items: start;
      }
      @media (max-width: 1000px) {
        .cols {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        min-width: 0;
      }
      .card-title {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0 0 var(--space-14);
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .card-title .material-symbols-outlined {
        font-size: var(--icon-nav);
        color: var(--tohfa-amber);
      }
      .card-title.history {
        color: var(--tohfa-amber);
      }

      /* Label/value rows (design 55 card 01, design 57/58 "Farming") */
      .kv {
        margin: 0;
      }
      .kv-row {
        display: flex;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-6) 0;
        font-size: var(--fs-cell);
      }
      .kv-row dt {
        color: var(--tohfa-slate);
      }
      .kv-row dd {
        margin: 0;
        font-weight: var(--fw-bold);
        text-align: right;
      }
      /* Stacked label-over-value grid (design 55 cards 02/03, design 57 card 01) */
      .grid {
        display: grid;
        grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr));
        gap: var(--space-14) var(--space-16);
        margin: 0;
      }
      .grid.four {
        --cols: 4;
      }
      @media (max-width: 720px) {
        .grid,
        .grid.four {
          --cols: 2;
        }
      }
      .grid dt {
        font-size: var(--fs-label);
        color: var(--tohfa-muted);
        margin-bottom: var(--space-4);
      }
      .grid dd {
        margin: 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        overflow-wrap: anywhere;
      }
      .note {
        margin-top: var(--space-4);
        font-size: var(--fs-label);
        font-weight: var(--fw-medium);
        color: var(--tohfa-slate);
      }

      /* ---------- FMB rows ---------- */
      .file-row {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        margin-top: var(--space-12);
        padding: var(--space-10) var(--space-12);
        border-radius: var(--r-sm);
        background: var(--tohfa-page);
        flex-wrap: wrap;
      }
      .file-row > .material-symbols-outlined {
        color: var(--err);
      }
      .file-meta {
        flex: 1 1 160px;
        min-width: 0;
      }
      .file-meta small {
        display: block;
        font-size: var(--fs-label);
        color: var(--tohfa-muted);
      }
      .file-meta strong {
        font-size: var(--fs-cell);
      }
      .actions {
        display: inline-flex;
        gap: var(--space-8);
        flex-wrap: wrap;
      }

      /* ---------- KYC table (design 55) ---------- */
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--fs-cell);
      }
      th {
        padding: var(--space-8) var(--space-6);
        text-align: left;
        font-size: var(--fs-label);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
        border-bottom: var(--border-divider);
      }
      td {
        padding: var(--space-10) var(--space-6);
        border-bottom: var(--border-divider);
        vertical-align: middle;
      }
      tr:last-child td {
        border-bottom: none;
      }
      .doc-name {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
      }
      .doc-name .material-symbols-outlined {
        color: var(--tohfa-slate);
      }
      .btn-xs {
        padding: 6px 10px;
        font-size: var(--fs-label);
        min-height: 32px;
      }

      /* ---------- KYC rows (design 57/58) ---------- */
      .doc-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
      }
      .doc-item {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        flex-wrap: wrap;
      }
      .tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        flex: none;
        border-radius: var(--r-sm);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .doc-text {
        flex: 1 1 160px;
        min-width: 0;
      }
      .doc-text strong {
        display: block;
        font-size: var(--fs-cell);
      }
      .doc-text small {
        font-size: var(--fs-label);
        color: var(--tohfa-muted);
      }

      /* ---------- Notes, banners ---------- */
      .info,
      .banner {
        display: flex;
        gap: var(--space-8);
        align-items: flex-start;
        margin-top: var(--space-14);
        padding: var(--space-10) var(--space-12);
        border-radius: var(--r-sm);
        font-size: var(--fs-dense);
        line-height: 1.45;
      }
      .info {
        background: var(--info-bg);
        color: var(--info);
      }
      .banner {
        margin: 0 0 var(--space-14);
      }
      .banner-danger {
        background: var(--err-bg);
        color: var(--err);
      }
      .banner-success {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .banner strong {
        font-weight: var(--fw-bold);
      }

      /* ---------- Request info ---------- */
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
      }
      .chip {
        padding: 7px 12px;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
      }
      .chip[aria-pressed='true'] {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .chip:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .chip:disabled {
        cursor: not-allowed;
        opacity: 0.6;
      }
      .group {
        margin: 0 0 var(--space-14);
        padding: 0;
        border: none;
      }
      .group legend {
        padding: 0;
      }
      textarea.tohfa-input {
        min-height: 92px;
        resize: vertical;
      }
      .error {
        margin: var(--space-6) 0 0;
        font-size: var(--fs-dense);
        color: var(--err);
      }
      .counter {
        margin-top: var(--space-4);
        text-align: right;
        font-size: var(--fs-label);
        color: var(--tohfa-muted);
      }
      .block-btn {
        width: 100%;
        min-height: var(--tohfa-min-touch-target);
        margin-top: var(--space-14);
      }
      .advance-btn {
        margin: 0 0 var(--space-14);
      }
      .row-head {
        padding: var(--space-10) var(--space-6);
        font-size: var(--fs-cell);
        font-weight: var(--fw-regular);
        color: var(--tohfa-ink);
        border-bottom: var(--border-divider);
      }
      tr:last-child .row-head {
        border-bottom: none;
      }
      .doc-list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .field + .field {
        margin-top: var(--space-14);
      }

      /* ---------- Requirements ---------- */
      .req-box {
        padding: var(--space-14);
        border-radius: var(--r-sm);
        background: var(--tohfa-page);
        margin-bottom: var(--space-14);
      }
      .req-box h4 {
        margin: 0 0 var(--space-8);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .req-list {
        list-style: none;
        margin: 0 0 var(--space-14);
        padding: 0;
      }
      .req-box .req-list {
        margin: 0;
      }
      .req-list li {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-6) 0;
        font-size: var(--fs-cell);
      }
      .req-list li span.text {
        flex: 1;
      }
      .ic-success {
        color: var(--ok);
      }
      .ic-warning {
        color: var(--warn);
      }
      .ic-danger {
        color: var(--err);
      }
      .ic-neutral {
        color: var(--tohfa-muted);
      }
      .readonly-box {
        min-height: 60px;
        padding: var(--space-10) var(--space-12);
        border: var(--border-input);
        border-radius: var(--r-tab);
        font-size: var(--fs-cell);
        white-space: pre-wrap;
      }
      .readonly-box p {
        margin: 0;
      }
      .readonly-box p + p {
        margin-top: var(--space-8);
      }

      /* ---------- History ---------- */
      .history-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
      }
      .history-item {
        padding: var(--space-10) var(--space-12);
        border-radius: var(--r-sm);
        background: var(--tohfa-page);
        font-size: var(--fs-dense);
      }
      .history-item.ok {
        background: var(--ok-bg);
      }
      .history-item.bad {
        background: var(--err-bg);
      }
      .history-item .when {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        color: var(--tohfa-slate);
      }
      .history-item .when .material-symbols-outlined {
        font-size: var(--icon-row-action);
      }
      .history-item strong {
        display: block;
        margin-top: var(--space-4);
        font-size: var(--fs-cell);
      }
      .history-item.ok strong {
        color: var(--ok);
      }
      .history-item.bad strong {
        color: var(--err);
      }
      .history-item p {
        margin: var(--space-4) 0 0;
        color: var(--tohfa-slate);
      }

      /* ---------- Footer ---------- */
      .footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-12);
        margin-top: var(--space-18);
        flex-wrap: wrap;
      }
      .footer .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        min-width: 200px;
      }
      .btn-reject {
        background: var(--tohfa-surface);
        color: var(--err);
        border: 1px solid var(--err);
        border-radius: var(--r-md);
        padding: 12px 26px;
        font-size: var(--fs-button-l);
      }
      .btn-reject:hover:not(:disabled) {
        background: var(--err-bg);
      }
      .btn-outline-full {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-md);
        padding: 10px 16px;
        font-size: var(--fs-cell);
      }
      .btn-outline-full:hover:not(:disabled) {
        background: var(--tohfa-page);
      }
      .msg {
        margin: 0 0 var(--space-12);
        padding: var(--space-10) var(--space-12);
        border-radius: var(--r-sm);
        font-size: var(--fs-dense);
      }
      .msg-ok {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .msg-err {
        background: var(--err-bg);
        color: var(--err);
      }
      .msg:empty {
        display: none;
      }

      /* ---------- Modals ---------- */
      .backdrop {
        position: fixed;
        inset: 0;
        z-index: 100;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-24);
        background: color-mix(in srgb, var(--tohfa-ink) 45%, transparent);
      }
      .modal {
        width: 100%;
        max-width: 480px;
        padding: var(--space-24);
        border-radius: var(--r-dialog);
        background: var(--tohfa-surface);
        box-shadow: var(--shadow-dialog);
      }
      .modal h2 {
        margin: 0 0 var(--space-6);
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-bold);
      }
      .modal > p {
        margin: 0 0 var(--space-14);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-8);
        margin-top: var(--space-18);
      }
      .modal-actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
      }
      .preview-modal {
        width: 100%;
        max-width: 560px;
        padding: var(--space-24);
        border-radius: var(--r-dialog);
        background: var(--tohfa-surface);
        box-shadow: var(--shadow-dialog);
      }
      .pm-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        margin-bottom: var(--space-16);
      }
      .pm-title-wrap {
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }
      .pm-title {
        margin: 0;
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-xbold);
      }
      .pm-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .pm-card {
        padding: var(--space-16);
        border: var(--border-card);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
      }
      .pm-kv {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-12);
        margin: 0;
      }
      .pm-kv dt {
        font-size: var(--fs-label);
        color: var(--tohfa-muted);
        margin-bottom: 2px;
      }
      .pm-kv dd {
        margin: 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .pm-sketch {
        margin-top: var(--space-14);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        overflow: hidden;
        background: var(--ok-bg);
      }
      .pm-sketch svg {
        width: 100%;
        height: 180px;
        display: block;
      }
      .sketch-shape {
        fill: var(--ok-bg);
        stroke: var(--ok);
        stroke-width: 3;
      }
      .state {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-18);
        text-align: center;
        color: var(--tohfa-slate);
      }
      .state.error {
        color: var(--err);
      }
      .loc-list {
        list-style: none;
        margin: var(--space-10) 0 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-8);
      }
      .reason {
        display: block;
        color: var(--err);
        font-size: var(--fs-dense);
      }
    `,
  ],
  template: `
    <a class="back" [routerLink]="backRoute()">
      <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>{{ backLabel() }}
    </a>
    <h1 class="page-title">{{ S.TITLE }}</h1>

    <!-- Polite live region for outcomes; errors use role=alert below. -->
    <p class="sr-only" aria-live="polite">{{ statusMsg() }}</p>

    <section class="tohfa-card state error" role="alert" *ngIf="!access.canView">{{ S.DENIED }}</section>
    <section class="tohfa-card state" role="status" *ngIf="access.canView && loading() && !app()">{{ S.LOADING }}</section>
    <section class="tohfa-card state error" role="alert" *ngIf="access.canView && !loading() && loadError() !== null">
      <strong>{{ S.ERROR_TITLE }}</strong>
      <span>{{ loadError() }}</span>
      <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="reload()">{{ S.RETRY }}</button>
    </section>

    <ng-container *ngIf="app() as a">
      <p class="msg msg-ok" *ngIf="statusMsg()">{{ statusMsg() }}</p>
      <p class="msg msg-err" *ngIf="errorMsg()" role="alert">{{ errorMsg() }}</p>

      <!-- ================= Header ================= -->
      <section class="tohfa-card head-card" aria-labelledby="applicant-name">
        <span class="avatar" aria-hidden="true">{{ initials() }}</span>
        <div class="who">
          <h2 id="applicant-name" tabindex="-1">{{ a.fullName }}</h2>
          <span class="app-id">
            {{ S.APPLICATION_ID }}: {{ a.applicationCode }}
            <button type="button" class="icon-btn" (click)="copyId()" [attr.aria-label]="S.COPY_ID" [title]="S.COPY_ID">
              <span class="material-symbols-outlined" aria-hidden="true">content_copy</span>
            </button>
          </span>
        </div>

        <dl class="head-blocks" *ngIf="layout() === 'pending'">
          <div class="hb">
            <dt>{{ S.HEAD_STATUS }}</dt>
            <dd><span class="tohfa-badge tohfa-badge-lg dot" [ngClass]="'tohfa-badge-' + tone()">{{ label() }}</span></dd>
          </div>
          <div class="hb">
            <dt>{{ S.HEAD_ZONE }}</dt>
            <dd><span class="material-symbols-outlined" aria-hidden="true">location_on</span>{{ a.zone }}</dd>
          </div>
          <div class="hb">
            <dt>{{ S.HEAD_METHOD }}</dt>
            <dd class="leaf"><span class="material-symbols-outlined" aria-hidden="true">eco</span>{{ a.farmingMethod }}</dd>
          </div>
          <div class="hb">
            <dt>{{ S.HEAD_SUBMITTED_ON }}</dt>
            <dd><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>{{ formatDay(a.submittedAt) }}</dd>
          </div>
        </dl>

        <dl class="head-blocks" *ngIf="layout() !== 'pending'">
          <div class="hb">
            <dt class="sr-only">{{ S.HEAD_STATUS }}</dt>
            <dd>
              <span class="state-block" [ngClass]="a.status === 'REJECTED' ? 'state-danger' : 'state-success'">
                <span class="row">
                  <span class="material-symbols-outlined" aria-hidden="true">{{ a.status === 'REJECTED' ? 'cancel' : 'check_circle' }}</span>
                  {{ layout() === 'ready' ? S.DOCS_COMPLETE : label() }}
                </span>
                <small *ngIf="layout() === 'ready'">{{ S.READY_FOR_APPROVAL }}</small>
              </span>
            </dd>
          </div>
          <div class="hb">
            <dt>{{ S.HEAD_SUBMITTED }}</dt>
            <dd><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>{{ formatDay(a.submittedAt) }}</dd>
          </div>
          <div class="hb" *ngIf="layout() === 'decided'">
            <dt>{{ a.status === 'REJECTED' ? S.HEAD_REJECTED : S.HEAD_APPROVED }}</dt>
            <dd>
              <span class="material-symbols-outlined" aria-hidden="true" *ngIf="a.decidedAt">calendar_today</span>{{ formatDay(a.decidedAt) }}
            </dd>
          </div>
          <div class="hb">
            <dt>{{ S.HEAD_ZONE }}</dt>
            <dd><span class="material-symbols-outlined" aria-hidden="true">location_on</span>{{ a.zone }}</dd>
          </div>
        </dl>
      </section>

      <!-- ================= PENDING (design 55/56) ================= -->
      <div class="cols" *ngIf="layout() === 'pending'">
        <div class="col">
          <section class="tohfa-card" aria-labelledby="c-applicant">
            <h3 class="card-title" id="c-applicant">
              <span class="material-symbols-outlined" aria-hidden="true">person</span>01 {{ S.CARD_APPLICANT_DETAILS }}
            </h3>
            <dl class="kv">
              <div class="kv-row"><dt>{{ S.F_NAME }}</dt><dd>{{ a.fullName }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_PHONE }}</dt><dd>{{ a.phone }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_ADDRESS }}</dt><dd>{{ a.address }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_SUBMITTED }}</dt><dd>{{ formatDay(a.submittedAt) }}</dd></div>
            </dl>
          </section>

          <ng-container *ngTemplateOutlet="farmCard; context: { $implicit: '02', compact: true }"></ng-container>

          <section class="tohfa-card" aria-labelledby="c-farming">
            <h3 class="card-title" id="c-farming">
              <span class="material-symbols-outlined" aria-hidden="true">eco</span>03 {{ S.CARD_FARMING_DETAILS }}
            </h3>
            <dl class="grid">
              <div><dt>{{ S.F_FARMING_TYPE }}</dt><dd>{{ a.farmingMethod }}</dd></div>
              <div><dt>{{ S.F_CROPS }}</dt><dd>{{ a.crops }}</dd></div>
              <div><dt>{{ S.F_FARM_NAME }}</dt><dd>{{ a.farmName }}</dd></div>
              <div><dt>{{ S.F_WATER_SOURCE }}</dt><dd>{{ a.waterSource }}</dd></div>
            </dl>
          </section>

          <section class="tohfa-card" aria-labelledby="c-kyc">
            <h3 class="card-title" id="c-kyc">
              <span class="material-symbols-outlined" aria-hidden="true">description</span>04 {{ S.CARD_KYC }}
            </h3>
            <table>
              <thead>
                <tr>
                  <th scope="col">{{ S.COL_DOCUMENT }}</th>
                  <th scope="col">{{ S.COL_DETAILS }}</th>
                  <th scope="col">{{ S.COL_SUBMITTED_ON }}</th>
                  <th scope="col">{{ S.COL_STATUS }}</th>
                  <th scope="col">{{ S.COL_ACTION }}</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let row of a.documents; trackBy: trackRow">
                  <th scope="row" class="row-head">
                    <span class="doc-name"><span class="material-symbols-outlined" aria-hidden="true">{{ row.icon }}</span>{{ row.title }}</span>
                  </th>
                  <td>
                    {{ row.details }}
                    <span class="reason" *ngIf="row.reason">{{ row.reason }}</span>
                  </td>
                  <td>{{ row.documentKey ? formatDay(a.submittedAt) : S.DASH }}</td>
                  <td><span class="tohfa-badge" [ngClass]="'tohfa-badge-' + row.pill.tone">{{ row.pill.label }}</span></td>
                  <td>
                    <span class="actions">
                      <button
                        *ngIf="row.documentKey"
                        type="button"
                        class="tohfa-btn tohfa-btn-secondary btn-xs"
                        [attr.aria-label]="S.PREVIEW + ' ' + row.title"
                        (click)="openDocPreview(row)"
                      >{{ S.PREVIEW }}</button>
                      <ng-container *ngIf="canReviewDoc(row)">
                        <button
                          type="button"
                          class="tohfa-btn tohfa-btn-outline-amber btn-xs"
                          [disabled]="busy()"
                          [attr.aria-label]="S.MARK_VERIFIED + ' ' + row.title"
                          (click)="verifyDocument(row)"
                        >{{ S.MARK_VERIFIED }}</button>
                        <button
                          type="button"
                          class="tohfa-btn btn-reject btn-xs"
                          [disabled]="busy()"
                          [attr.aria-label]="S.REJECT_DOC + ' ' + row.title"
                          (click)="openDocReject(row)"
                        >{{ S.REJECT_DOC }}</button>
                      </ng-container>
                      <span *ngIf="!row.documentKey" class="muted">{{ S.DASH }}</span>
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div class="info">
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
              <span>{{ reviewable() ? S.DOC_NOTE_PENDING : S.NOT_REVIEWABLE }}</span>
            </div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card" aria-labelledby="c-request" *ngIf="access.canRequestInfo || a.infoRequest">
            <h3 class="card-title" id="c-request">
              <span class="material-symbols-outlined" aria-hidden="true">mail</span>05 {{ S.CARD_REQUEST_INFO }}
            </h3>
            <p class="banner banner-success" *ngIf="a.infoRequest as open">
              <span class="material-symbols-outlined" aria-hidden="true">schedule_send</span>
              <span>{{ S.RI_OPEN(formatDay(open.requestedAt), open.items) }}<br />{{ open.message }}</span>
            </p>
            <ng-container *ngIf="access.canRequestInfo && reviewable()">
              <fieldset class="group" [attr.aria-describedby]="riProblem() === 'items' ? 'ri-items-err' : null">
                <legend class="tohfa-label tohfa-label-required">{{ S.RI_WHAT_MISSING }}</legend>
                <div class="chips">
                  <button
                    *ngFor="let chip of infoOptions"
                    type="button"
                    class="chip"
                    [attr.aria-pressed]="riItems().includes(chip.item)"
                    (click)="toggleChip(chip.item)"
                  >{{ chip.label }}</button>
                </div>
                <p class="error" id="ri-items-err" *ngIf="riProblem() === 'items'">{{ S.RI_ERR_ITEMS }}</p>
              </fieldset>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="ri-message">{{ S.RI_MESSAGE }}</label>
                <textarea
                  id="ri-message"
                  class="tohfa-input"
                  [placeholder]="S.RI_PLACEHOLDER"
                  [maxLength]="messageMax"
                  [(ngModel)]="riMessage"
                  [attr.aria-invalid]="riProblem() === 'message'"
                  [attr.aria-describedby]="riProblem() === 'message' ? 'ri-msg-err' : null"
                ></textarea>
                <p class="error" id="ri-msg-err" *ngIf="riProblem() === 'message'">{{ S.RI_ERR_MESSAGE(messageMin) }}</p>
              </div>
              <div class="info">
                <span class="material-symbols-outlined" aria-hidden="true">info</span>
                <span>{{ S.RI_NOTE }}</span>
              </div>
              <button type="button" class="tohfa-btn tohfa-btn-primary-l block-btn" [disabled]="busy()" (click)="sendRequestInfo()">
                <span class="material-symbols-outlined" aria-hidden="true">send</span>{{ busy() ? S.WORKING : S.RI_SEND }}
              </button>
            </ng-container>
            <div class="info" *ngIf="access.canRequestInfo && !reviewable()">
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
              <span>{{ S.RI_NOT_REVIEWABLE }}</span>
            </div>
          </section>

          <section class="tohfa-card" aria-labelledby="c-decision">
            <h3 class="card-title" id="c-decision">
              <span class="material-symbols-outlined" aria-hidden="true">gavel</span>06 {{ S.CARD_DECISION }}
            </h3>
            <ng-container *ngIf="a.status === 'DOCS_REVIEW' && access.canAdvance">
              <p class="banner banner-danger" *ngIf="a.advanceBlocked" id="advance-blocked">
                <span class="material-symbols-outlined" aria-hidden="true">warning</span>
                <span><strong>{{ S.ADVANCE_BLOCKED_PREFIX }}</strong> {{ a.advanceBlocked }}</span>
              </p>
              <button
                type="button"
                class="tohfa-btn tohfa-btn-primary-l block-btn"
                [disabled]="busy() || !a.gates.farmVerification.met"
                [attr.aria-describedby]="a.advanceBlocked ? 'advance-blocked' : null"
                (click)="advance()"
              >
                <span class="material-symbols-outlined" aria-hidden="true">travel_explore</span>{{ S.ADVANCE }}
              </button>
            </ng-container>
            <p class="banner banner-danger" *ngIf="a.approveBlocked" id="blocked-msg">
              <span class="material-symbols-outlined" aria-hidden="true">warning</span>
              <span><strong>{{ S.BLOCKED_PREFIX }}</strong> {{ a.approveBlocked }}</span>
            </p>
            <ng-container *ngTemplateOutlet="notesEditor"></ng-container>
          </section>

          <ng-container *ngTemplateOutlet="historyCard"></ng-container>
        </div>
      </div>

      <!-- ================= READY (design 57) and DECIDED (design 58) ================= -->
      <div class="cols" *ngIf="layout() !== 'pending'">
        <div class="col">
          <section class="tohfa-card" aria-labelledby="c-applicant2">
            <h3 class="card-title" id="c-applicant2">
              <span class="material-symbols-outlined" aria-hidden="true">person</span>01 · {{ S.CARD_APPLICANT }}
            </h3>
            <dl class="grid" *ngIf="layout() === 'ready'">
              <div><dt>{{ S.F_NAME }}</dt><dd>{{ a.fullName }}</dd></div>
              <div><dt>{{ S.F_ZONE }}</dt><dd>{{ a.zone }}</dd></div>
              <div><dt>{{ S.F_PHONE }}</dt><dd>{{ a.phone }}</dd></div>
              <div><dt>{{ S.F_APPLICATION_ID }}</dt><dd>{{ a.applicationCode }}</dd></div>
              <div><dt>{{ S.F_ADDRESS }}</dt><dd>{{ a.address }}</dd></div>
              <div><dt>{{ S.F_SUBMITTED }}</dt><dd>{{ formatDay(a.submittedAt) }}</dd></div>
            </dl>
            <dl class="kv" *ngIf="layout() === 'decided'">
              <div class="kv-row"><dt>{{ S.F_NAME }}</dt><dd>{{ a.fullName }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_PHONE }}</dt><dd>{{ a.phone }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_ADDRESS }}</dt><dd>{{ a.address }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_ZONE }}</dt><dd>{{ a.zone }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_APPLICATION_ID }}</dt><dd>{{ a.applicationCode }}</dd></div>
              <div class="kv-row">
                <dt>{{ S.F_APPLICATION_STATUS }}</dt>
                <dd><span class="tohfa-badge" [ngClass]="'tohfa-badge-' + tone()">{{ label() }}</span></dd>
              </div>
              <div class="kv-row"><dt>{{ S.F_SUBMITTED }}</dt><dd>{{ formatDay(a.submittedAt) }}</dd></div>
              <div class="kv-row">
                <dt>{{ a.status === 'REJECTED' ? S.HEAD_REJECTED : S.F_APPROVED }}</dt><dd>{{ formatDay(a.decidedAt) }}</dd>
              </div>
            </dl>
          </section>

          <ng-container *ngTemplateOutlet="farmCard; context: { $implicit: '02 ·', compact: false }"></ng-container>

          <section class="tohfa-card" aria-labelledby="c-kyc2">
            <h3 class="card-title" id="c-kyc2">
              <span class="material-symbols-outlined" aria-hidden="true">description</span>03 · {{ S.CARD_KYC }}
            </h3>
            <ul class="doc-list">
              <li class="doc-item" *ngFor="let row of a.documents; trackBy: trackRow">
                <span class="tile" aria-hidden="true"><span class="material-symbols-outlined">{{ row.icon }}</span></span>
                <span class="doc-text">
                  <strong>{{ row.title }}</strong>
                  <small>{{ row.details }}</small>
                  <small class="reason" *ngIf="row.reason">{{ row.reason }}</small>
                </span>
                <span class="tohfa-badge" [ngClass]="'tohfa-badge-' + row.pill.tone">
                  <span class="material-symbols-outlined" aria-hidden="true" *ngIf="row.pill.tone === 'success'" style="font-size: var(--icon-row-action)">check_circle</span>
                  {{ row.pill.label }}
                </span>
                <span class="actions" *ngIf="row.documentKey">
                  <button type="button" class="tohfa-btn tohfa-btn-outline-amber btn-xs" [attr.aria-label]="S.PREVIEW + ' ' + row.title" (click)="openDocPreview(row)">
                    <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ S.PREVIEW }}
                  </button>
                  <a
                    *ngIf="row.fileUrl"
                    class="tohfa-btn tohfa-btn-outline-amber btn-xs"
                    [href]="row.fileUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    [attr.aria-label]="S.OPEN_FILE + ' ' + row.title"
                  >
                    <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>{{ S.OPEN_FILE }}
                  </a>
                </span>
                <span class="actions" *ngIf="canReviewDoc(row)">
                  <button
                    type="button"
                    class="tohfa-btn tohfa-btn-outline-amber btn-xs"
                    [disabled]="busy()"
                    [attr.aria-label]="S.MARK_VERIFIED + ' ' + row.title"
                    (click)="verifyDocument(row)"
                  >{{ S.MARK_VERIFIED }}</button>
                </span>
              </li>
            </ul>
            <div class="info" *ngIf="layout() === 'ready'">
              <span class="material-symbols-outlined" aria-hidden="true">info</span>
              <span>{{ S.DOC_NOTE_COMPLETE }}</span>
            </div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card" aria-labelledby="c-farming2">
            <h3 class="card-title" id="c-farming2">
              <span class="material-symbols-outlined" aria-hidden="true">eco</span>04 · {{ S.CARD_FARMING }}
            </h3>
            <dl class="kv">
              <div class="kv-row"><dt>{{ S.F_FARMING_TYPE }}</dt><dd>{{ a.farmingMethod }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_CROPS }}</dt><dd>{{ a.crops }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_FARM_NAME }}</dt><dd>{{ a.farmName }}</dd></div>
              <div class="kv-row"><dt>{{ S.F_WATER_SOURCE }}</dt><dd>{{ a.waterSource }}</dd></div>
            </dl>
          </section>

          <!-- design 57: Requirements for Approval -->
          <section class="tohfa-card" aria-labelledby="c-req" *ngIf="layout() === 'ready'">
            <h3 class="card-title" id="c-req">
              <span class="material-symbols-outlined" aria-hidden="true">fact_check</span>05 · {{ S.CARD_REQUIREMENTS }}
            </h3>
            <ng-container *ngTemplateOutlet="reqList"></ng-container>
            <p class="banner banner-success">
              <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
              <span><strong>{{ S.READY_TITLE }}</strong><br />{{ S.READY_BODY }}</span>
            </p>
            <ng-container *ngTemplateOutlet="notesEditor"></ng-container>
          </section>

          <!-- design 58: Decision (read-only) -->
          <section class="tohfa-card" aria-labelledby="c-dec2" *ngIf="layout() === 'decided'">
            <h3 class="card-title" id="c-dec2">
              <span class="material-symbols-outlined" aria-hidden="true">task_alt</span>05 · {{ S.CARD_DECISION }}
            </h3>
            <div class="req-box">
              <h4>{{ S.REQUIREMENTS_SUB }}</h4>
              <ng-container *ngTemplateOutlet="reqList"></ng-container>
            </div>
            <div class="field" *ngIf="a.status === 'REJECTED'">
              <span class="tohfa-label" id="ro-reason">{{ S.REJECTION_REASON }}</span>
              <div class="readonly-box" aria-labelledby="ro-reason"><p>{{ a.rejectionText }}</p></div>
            </div>
            <div class="field">
              <span class="tohfa-label" id="ro-notes">{{ S.REVIEW_NOTES }}</span>
              <div class="readonly-box" aria-labelledby="ro-notes">
                <p *ngFor="let n of a.notes">{{ n }}</p>
                <p class="muted" *ngIf="a.notes.length === 0">{{ S.NOTES_EMPTY }}</p>
              </div>
            </div>
          </section>

          <ng-container *ngTemplateOutlet="historyCard"></ng-container>
        </div>
      </div>

      <!-- ================= Footer ================= -->
      <div class="footer" *ngIf="layout() !== 'decided'">
        <ng-container *ngIf="access.canDecide; else readOnly">
          <!-- design 56: Approve (disabled while blocked) then Reject -->
          <ng-container *ngIf="layout() === 'pending'">
            <button
              type="button"
              class="tohfa-btn tohfa-btn-primary-l"
              [disabled]="!canApproveNow() || busy()"
              [title]="a.approveBlocked ? S.BLOCKED_PREFIX + ' ' + a.approveBlocked : ''"
              [attr.aria-describedby]="a.approveBlocked ? 'blocked-msg' : null"
              (click)="showApprove.set(true)"
            >
              <span class="material-symbols-outlined" aria-hidden="true">check</span>{{ S.APPROVE }}
            </button>
            <button type="button" class="tohfa-btn btn-reject" [disabled]="busy() || a.status === 'AUDIT'" (click)="openReject()">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>{{ S.REJECT }}
            </button>
          </ng-container>
          <!-- design 57: Reject then Approve Application -->
          <ng-container *ngIf="layout() === 'ready'">
            <button type="button" class="tohfa-btn btn-reject" [disabled]="busy()" (click)="openReject()">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>{{ S.REJECT }}
            </button>
            <button type="button" class="tohfa-btn tohfa-btn-primary-l" [disabled]="busy()" (click)="showApprove.set(true)">
              <span class="material-symbols-outlined" aria-hidden="true">check</span>{{ S.APPROVE_APPLICATION }}
            </button>
          </ng-container>
        </ng-container>
        <ng-template #readOnly><p class="muted">{{ S.READ_ONLY }}</p></ng-template>
      </div>

      <!-- ================= Shared fragments ================= -->
      <ng-template #farmCard let-num let-compact="compact">
        <section class="tohfa-card" aria-labelledby="c-farm">
          <h3 class="card-title" id="c-farm">
            <span class="material-symbols-outlined" aria-hidden="true">{{ compact ? 'landscape' : 'location_on' }}</span>{{ num }} {{ S.CARD_FARM_LAND }}
          </h3>
          <dl class="grid" [class.four]="compact">
            <div><dt>{{ compact ? S.F_LOCATION : S.F_FARM_LOCATION }}</dt><dd>{{ a.farmLocation }}</dd></div>
            <div *ngIf="compact"><dt>{{ S.F_ZONE }}</dt><dd>{{ a.zone }}</dd></div>
            <div><dt>{{ S.F_LAND_AREA }}</dt><dd>{{ a.landArea }}</dd></div>
            <div *ngIf="compact">
              <dt>{{ S.F_FMB_SKETCH }}</dt>
              <dd><span class="tohfa-badge" [ngClass]="'tohfa-badge-' + fmbPill().tone">{{ fmbPill().label }}</span></dd>
            </div>
            <div *ngIf="!compact"><dt>{{ S.F_MARKED_AREA }}</dt><dd>{{ a.markedArea }}</dd></div>
          </dl>
          <ul class="loc-list">
            <li class="file-row" *ngFor="let loc of a.locations; trackBy: trackLocation">
              <span class="material-symbols-outlined" aria-hidden="true">map</span>
              <span class="file-meta">
                <small>{{ loc.label }} · {{ loc.place }}</small>
                <strong>{{ loc.hasBoundary ? loc.markedArea : S.FMB_NO_BOUNDARY }}</strong>
                <small class="reason" *ngIf="loc.reason">{{ loc.reason }}</small>
              </span>
              <span class="tohfa-badge" [ngClass]="'tohfa-badge-' + loc.pill.tone">{{ loc.pill.label }}</span>
              <span class="actions">
                <button
                  *ngIf="loc.polygon"
                  type="button"
                  class="tohfa-btn tohfa-btn-outline-amber btn-xs"
                  [attr.aria-label]="S.VIEW + ' ' + loc.label"
                  (click)="openFmbPreview(loc)"
                >
                  <span class="material-symbols-outlined" aria-hidden="true">visibility</span>{{ S.VIEW }}
                </button>
                <ng-container *ngIf="canReviewFmb(loc)">
                  <button
                    type="button"
                    class="tohfa-btn tohfa-btn-outline-amber btn-xs"
                    [disabled]="busy()"
                    [attr.aria-label]="S.VERIFY_FMB + ' ' + loc.label"
                    (click)="verifyFmb(loc)"
                  >{{ S.VERIFY_FMB }}</button>
                  <button
                    type="button"
                    class="tohfa-btn btn-reject btn-xs"
                    [disabled]="busy()"
                    [attr.aria-label]="S.REJECT_FMB + ' ' + loc.label"
                    (click)="openFmbReject(loc)"
                  >{{ S.REJECT_FMB }}</button>
                </ng-container>
              </span>
            </li>
          </ul>
        </section>
      </ng-template>

      <ng-template #reqList>
        <ul class="req-list">
          <li *ngFor="let r of requirements()">
            <span class="material-symbols-outlined" aria-hidden="true" [ngClass]="'ic-' + r.pill.tone">
              {{ r.pill.tone === 'success' ? 'check_circle' : r.pill.tone === 'danger' ? 'cancel' : 'schedule' }}
            </span>
            <span class="text">{{ r.label }}</span>
            <span class="tohfa-badge tohfa-badge-sm" [ngClass]="'tohfa-badge-' + r.pill.tone">{{ r.pill.label }}</span>
          </li>
        </ul>
      </ng-template>

      <ng-template #notesEditor>
        <ng-container *ngIf="access.canAddNote">
          <div class="field">
            <label class="tohfa-label" for="review-notes">{{ S.REVIEW_NOTES }}</label>
            <textarea
              id="review-notes"
              class="tohfa-input"
              [placeholder]="S.NOTES_PLACEHOLDER"
              [maxLength]="noteMax"
              [(ngModel)]="noteText"
              aria-describedby="notes-counter"
            ></textarea>
            <div class="counter" id="notes-counter">{{ S.NOTES_COUNTER(noteText.length, noteMax) }}</div>
          </div>
          <button type="button" class="tohfa-btn btn-outline-full block-btn" [disabled]="noteText.trim().length === 0 || busy()" (click)="saveNote()">
            <span class="material-symbols-outlined" aria-hidden="true">save</span>{{ S.SAVE_PROGRESS }}
          </button>
        </ng-container>
      </ng-template>

      <ng-template #historyCard>
        <section class="tohfa-card" aria-labelledby="c-history" *ngIf="a.history.length">
          <h3 class="card-title history" id="c-history">
            <span class="material-symbols-outlined" aria-hidden="true">history</span>{{ S.CARD_HISTORY }}
          </h3>
          <ol class="history-list">
            <li *ngFor="let h of a.history" class="history-item" [class.ok]="h.tone === 'ok'" [class.bad]="h.tone === 'bad'">
              <span class="when"><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span>{{ historyWhen(h) }}</span>
              <strong>{{ h.label }}</strong>
              <p *ngIf="h.note">{{ h.note }}</p>
            </li>
          </ol>
        </section>
      </ng-template>

      <!-- ================= Approve dialog ================= -->
      <div class="backdrop" *ngIf="showApprove()" (click)="onBackdrop($event, 'approve')">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="approve-title" tohfaDialogFocus (dialogClose)="showApprove.set(false)">
          <h2 id="approve-title">{{ S.APPROVE_TITLE }}</h2>
          <p>{{ S.APPROVE_BODY }}</p>
          <label class="tohfa-label" for="approve-note">{{ S.APPROVE_NOTE }}</label>
          <textarea id="approve-note" class="tohfa-input" data-autofocus [maxLength]="approveNoteMax" [(ngModel)]="approveNote"></textarea>
          <div class="modal-actions">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="showApprove.set(false)">{{ S.CANCEL }}</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary-l" [disabled]="busy()" (click)="confirmApprove()">
              {{ busy() ? S.WORKING : S.APPROVE_CONFIRM }}
            </button>
          </div>
        </div>
      </div>

      <!-- ================= Reject application dialog ================= -->
      <div class="backdrop" *ngIf="showReject()" (click)="onBackdrop($event, 'reject')">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="reject-title" aria-describedby="reject-body" tohfaDialogFocus (dialogClose)="showReject.set(false)">
          <h2 id="reject-title">{{ S.REJECT_TITLE }}</h2>
          <p id="reject-body">{{ S.REJECT_BODY }}</p>
          <div class="field">
            <label class="tohfa-label tohfa-label-required" for="reject-code">{{ S.REJECT_CODE }}</label>
            <select id="reject-code" class="tohfa-input" data-autofocus [(ngModel)]="rejectCode">
              <option *ngFor="let c of rejectReasons" [value]="c.code">{{ c.label }}</option>
            </select>
          </div>
          <div class="field">
            <label class="tohfa-label tohfa-label-required" for="reject-reason">{{ S.REJECT_REASON }}</label>
            <textarea
              id="reject-reason"
              class="tohfa-input"
              [placeholder]="S.REJECT_PLACEHOLDER"
              [maxLength]="reasonMax"
              [(ngModel)]="rejectReason"
              [attr.aria-invalid]="rejectProblem() !== null"
              [attr.aria-describedby]="rejectProblem() !== null ? 'reject-err' : null"
            ></textarea>
            <p class="error" id="reject-err" *ngIf="rejectProblem() as problem">{{ problem }}</p>
          </div>
          <div class="modal-actions">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="showReject.set(false)">{{ S.CANCEL }}</button>
            <button type="button" class="tohfa-btn btn-reject" [disabled]="busy()" (click)="confirmReject()">
              {{ busy() ? S.WORKING : S.REJECT_CONFIRM }}
            </button>
          </div>
        </div>
      </div>

      <!-- ================= Reject document / FMB dialog ================= -->
      <div class="backdrop" *ngIf="reviewReject() as target" (click)="closeReviewReject($event)">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rr-title" tohfaDialogFocus (dialogClose)="reviewReject.set(null)">
          <h2 id="rr-title">{{ S.REVIEW_REJECT_TITLE(target.title) }}</h2>
          <div class="field">
            <label class="tohfa-label tohfa-label-required" for="rr-reason">{{ S.REVIEW_REJECT_LABEL }}</label>
            <textarea
              id="rr-reason"
              class="tohfa-input"
              data-autofocus
              [placeholder]="S.REVIEW_REJECT_PLACEHOLDER"
              [maxLength]="reasonMax"
              [(ngModel)]="reviewRejectReason"
              [attr.aria-invalid]="reviewRejectProblem() !== null"
              [attr.aria-describedby]="reviewRejectProblem() !== null ? 'rr-err' : null"
            ></textarea>
            <p class="error" id="rr-err" *ngIf="reviewRejectProblem() as problem">{{ problem }}</p>
          </div>
          <div class="modal-actions">
            <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="reviewReject.set(null)">{{ S.CANCEL }}</button>
            <button type="button" class="tohfa-btn btn-reject" [disabled]="busy()" (click)="confirmReviewReject()">
              {{ busy() ? S.WORKING : target.kind === 'doc' ? S.REJECT_DOC : S.REJECT_FMB }}
            </button>
          </div>
        </div>
      </div>

      <!-- ================= Document / FMB preview dialog ================= -->
      <div class="backdrop" *ngIf="previewTarget() as p" (click)="previewTarget.set(null)">
        <div
          class="preview-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pm-title"
          tohfaDialogFocus
          (dialogClose)="previewTarget.set(null)"
          (click)="$event.stopPropagation()"
        >
          <header class="pm-head">
            <div class="pm-title-wrap">
              <span class="tile" aria-hidden="true"><span class="material-symbols-outlined">{{ p.icon }}</span></span>
              <div>
                <h2 class="pm-title" id="pm-title">{{ p.title }}</h2>
              </div>
              <span class="tohfa-badge" [ngClass]="'tohfa-badge-' + p.pill.tone">{{ p.pill.label }}</span>
            </div>
            <button type="button" class="pm-close" [attr.aria-label]="S.CLOSE" (click)="previewTarget.set(null)">
              <span class="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </header>

          <div class="pm-card">
            <dl class="pm-kv">
              <div><dt>{{ S.F_NAME }}</dt><dd>{{ a.fullName }} ({{ a.applicationCode }})</dd></div>
              <div><dt>{{ S.COL_SUBMITTED_ON }}</dt><dd>{{ formatDay(a.submittedAt) }}</dd></div>
              <div><dt>{{ p.detailLabel }}</dt><dd>{{ p.details }}</dd></div>
              <div *ngIf="p.extraLabel"><dt>{{ p.extraLabel }}</dt><dd>{{ p.extraValue }}</dd></div>
            </dl>
            <div class="pm-sketch" *ngIf="p.polygon">
              <svg [attr.viewBox]="'0 0 ' + fmbW + ' ' + fmbH" role="img" [attr.aria-label]="S.FMB_PREVIEW_NOTE">
                <polygon class="sketch-shape" [attr.points]="p.polygon" />
              </svg>
            </div>
          </div>

          <div class="modal-actions">
            <a *ngIf="p.fileUrl" class="tohfa-btn tohfa-btn-secondary" [href]="p.fileUrl" target="_blank" rel="noopener noreferrer">
              <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>{{ S.OPEN_FILE }}
            </a>
            <button *ngIf="p.canVerify" type="button" class="tohfa-btn tohfa-btn-outline-amber" [disabled]="busy()" (click)="verifyFromPreview(p)">
              {{ p.kind === 'doc' ? S.MARK_VERIFIED : S.VERIFY_FMB }}
            </button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="previewTarget.set(null)">{{ S.CLOSE }}</button>
          </div>
        </div>
      </div>
    </ng-container>
  `,
})
export class FarmerApplicationDetailComponent implements OnInit {
  protected readonly S = S;
  protected readonly infoOptions = INFO_REQUEST_OPTIONS;
  protected readonly rejectReasons = REJECT_REASONS;
  protected readonly messageMin = INFO_MESSAGE_MIN;
  protected readonly messageMax = INFO_MESSAGE_MAX;
  protected readonly noteMax = REVIEW_NOTE_MAX;
  protected readonly reasonMax = REASON_MAX;
  protected readonly approveNoteMax = APPROVE_NOTE_MAX;
  protected readonly fmbW = FMB_VIEW_W;
  protected readonly fmbH = FMB_VIEW_H;

  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly api = inject(FarmerApplicationReviewService);
  private readonly farmers = inject(FarmersService);
  private readonly rbac = inject(RbacService);

  readonly access = applicationAccess(
    (code) => this.rbac.can(code),
    (code) => this.rbac.canMutate(code),
  );

  private id = '';
  private readonly zoneNames = signal<ReadonlyMap<string, string>>(new Map());

  /** The record on screen, always the server's last answer. */
  readonly app = signal<ApplicationReviewVm | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal<string | null>(null);
  /** A mutation is in flight; every action button is disabled meanwhile. */
  readonly busy = signal(false);
  readonly statusMsg = signal('');
  readonly errorMsg = signal('');
  readonly backRoute = computed(() =>
    this.route.snapshot.queryParamMap.get('from') === 'approvals' ? '/approvals' : '/farmer-applications',
  );
  readonly backLabel = computed(() =>
    this.route.snapshot.queryParamMap.get('from') === 'approvals' ? S.BACK_APPROVALS : S.BACK,
  );

  readonly showApprove = signal(false);
  readonly showReject = signal(false);
  readonly previewTarget = signal<PreviewVm | null>(null);
  readonly reviewReject = signal<ReviewRejectTarget | null>(null);
  readonly reviewRejectProblem = signal<string | null>(null);
  readonly rejectProblem = signal<string | null>(null);

  readonly riItems = signal<InfoRequestItem[]>([]);
  readonly riProblem = signal<'items' | 'message' | null>(null);
  riMessage = '';
  noteText = '';
  approveNote = '';
  rejectCode: RejectReasonCode = 'DOCUMENTS_INVALID';
  rejectReason = '';
  reviewRejectReason = '';

  // ---------- Stage ----------
  readonly layout = computed<ReviewLayout>(() => {
    const a = this.app();
    return a ? reviewLayout(a.status, a.gates.approval.met) : 'pending';
  });
  readonly reviewable = computed(() => isReviewable(this.app()?.status ?? ''));
  readonly canApproveNow = computed(() => {
    const a = this.app();
    return !!a && this.access.canDecide && a.status === 'FARM_VERIFICATION' && a.gates.approval.met;
  });

  // ---------- Header ----------
  readonly initials = computed(() => {
    const parts = (this.app()?.fullName ?? '').trim().split(/\s+/).filter((p) => p !== '' && p !== S.DASH);
    return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase() || S.DASH;
  });
  readonly label = computed(() => statusLabel(this.app()?.status ?? ''));
  readonly tone = computed<Tone>(() => statusTone(this.app()?.status ?? ''));
  readonly fmbPill = computed<Pill>(() => STATE_PILL[this.app()?.fmbState ?? 'MISSING']);

  readonly requirements = computed<RequirementVm[]>(() => {
    const a = this.app();
    if (!a) return [];
    const farm: Pill = a.fmbState === 'VERIFIED' ? { label: S.PILL_PROVIDED, tone: 'success' } : STATE_PILL[a.fmbState];
    return [
      { label: S.REQ_IDENTITY, pill: STATE_PILL[requiredDocState(a.documents, 'ID_PROOF')] },
      { label: S.REQ_LAND, pill: STATE_PILL[requiredDocState(a.documents, 'FARM_DOC')] },
      { label: S.REQ_FARM, pill: farm },
    ];
  });

  ngOnInit(): void {
    if (!this.access.canView) {
      this.loading.set(false);
      return;
    }
    // Zone names only label the record; a failure leaves the zone as the dash.
    this.farmers
      .zones()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (zones) => {
          this.zoneNames.set(new Map(zones.map((z) => [z.id, z.name])));
          if (this.app()) this.reload(true);
        },
        error: () => undefined,
      });
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.id = params.get('id') ?? '';
      this.app.set(null);
      this.resetForms();
      this.reload();
    });
  }

  /** GET the application. `quiet` keeps the current record on screen while it re-reads. */
  reload(quiet = false): void {
    if (this.id === '') {
      this.loading.set(false);
      this.loadError.set(S.NOT_FOUND);
      return;
    }
    if (!quiet) {
      this.loading.set(true);
      this.loadError.set(null);
    }
    this.api
      .getReviewDetail(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => {
          this.app.set(toApplicationReview(dto, this.zoneNames()));
          this.loading.set(false);
          this.loadError.set(null);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (quiet && this.app()) {
            this.errorMsg.set(applicationErrorMessage(err));
            return;
          }
          this.app.set(null);
          this.loadError.set(isNotFound(err) ? S.NOT_FOUND : applicationErrorMessage(err));
        },
      });
  }

  // ---------- Template helpers ----------
  trackRow = (_: number, row: ReviewDocRowVm): string => row.rowKey;
  trackLocation = (_: number, loc: ReviewLocationVm): string => loc.locationId;
  formatDay(value: string | null | undefined): string {
    return fmtDate(value);
  }
  historyWhen(h: HistoryVm): string {
    return fmtStamp(h.at);
  }

  canReviewDoc(row: ReviewDocRowVm): boolean {
    return this.access.canVerifyDocument && this.reviewable() && row.documentKey !== null && row.state !== 'VERIFIED';
  }

  canReviewFmb(loc: ReviewLocationVm): boolean {
    return this.access.canVerifyFmb && this.reviewable() && loc.hasBoundary && loc.state !== 'VERIFIED';
  }

  onBackdrop(event: MouseEvent, which: 'approve' | 'reject'): void {
    if (event.target !== event.currentTarget) return;
    if (which === 'approve') this.showApprove.set(false);
    else this.showReject.set(false);
  }

  closeReviewReject(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.reviewReject.set(null);
  }

  copyId(): void {
    const value = this.app()?.applicationCode ?? '';
    const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clip) {
      this.errorMsg.set(S.COPY_FAILED);
      return;
    }
    clip.writeText(value).then(
      () => this.announce(S.COPIED),
      () => this.errorMsg.set(S.COPY_FAILED),
    );
  }

  openDocPreview(row: ReviewDocRowVm): void {
    this.previewTarget.set({
      kind: 'doc',
      key: row.documentKey ?? row.rowKey,
      title: row.title,
      icon: row.icon,
      pill: row.pill,
      detailLabel: S.COL_DETAILS,
      details: row.details,
      extraLabel: row.reason ? S.REVIEW_REJECT_LABEL : null,
      extraValue: row.reason,
      fileUrl: row.fileUrl,
      polygon: null,
      canVerify: this.canReviewDoc(row),
    });
  }

  openFmbPreview(loc: ReviewLocationVm): void {
    this.previewTarget.set({
      kind: 'fmb',
      key: loc.locationId,
      title: loc.label,
      icon: 'map',
      pill: loc.pill,
      detailLabel: S.F_FARM_LOCATION,
      details: loc.place,
      extraLabel: S.F_MARKED_AREA,
      extraValue: loc.markedArea,
      fileUrl: null,
      polygon: loc.polygon,
      canVerify: this.canReviewFmb(loc),
    });
  }

  verifyFromPreview(p: PreviewVm): void {
    const call =
      p.kind === 'doc'
        ? this.api.reviewDocument(this.id, p.key, { decision: 'VERIFIED' })
        : this.api.reviewFmb(this.id, p.key, { decision: 'VERIFIED' });
    this.run(call, p.kind === 'doc' ? S.DOC_VERIFIED_MSG : S.FMB_VERIFIED_MSG, () => this.previewTarget.set(null));
  }

  toggleChip(item: InfoRequestItem): void {
    this.riItems.update((items) => (items.includes(item) ? items.filter((i) => i !== item) : [...items, item]));
    if (this.riProblem() === 'items') this.riProblem.set(null);
  }

  // ---------- Server actions ----------
  verifyDocument(row: ReviewDocRowVm): void {
    if (row.documentKey === null || !this.canReviewDoc(row)) return;
    this.run(this.api.reviewDocument(this.id, row.documentKey, { decision: 'VERIFIED' }), S.DOC_VERIFIED_MSG);
  }

  verifyFmb(loc: ReviewLocationVm): void {
    if (!this.canReviewFmb(loc)) return;
    this.run(this.api.reviewFmb(this.id, loc.locationId, { decision: 'VERIFIED' }), S.FMB_VERIFIED_MSG);
  }

  openDocReject(row: ReviewDocRowVm): void {
    if (row.documentKey === null) return;
    this.openReviewReject({ kind: 'doc', key: row.documentKey, title: row.title });
  }

  openFmbReject(loc: ReviewLocationVm): void {
    this.openReviewReject({ kind: 'fmb', key: loc.locationId, title: loc.label });
  }

  confirmReviewReject(): void {
    const target = this.reviewReject();
    if (!target) return;
    const problem = validateReason(this.reviewRejectReason);
    this.reviewRejectProblem.set(problem);
    if (problem !== null) return;
    const body = { decision: 'REJECTED' as const, reason: this.reviewRejectReason.trim() };
    const call = target.kind === 'doc' ? this.api.reviewDocument(this.id, target.key, body) : this.api.reviewFmb(this.id, target.key, body);
    this.run(call, target.kind === 'doc' ? S.DOC_REJECTED_MSG : S.FMB_REJECTED_MSG, () => this.reviewReject.set(null));
  }

  advance(): void {
    const a = this.app();
    if (!a || a.status !== 'DOCS_REVIEW' || !a.gates.farmVerification.met || !this.access.canAdvance) return;
    this.run(this.api.advance(this.id), S.ADVANCED_MSG);
  }

  sendRequestInfo(): void {
    const problem = validateRequestInfo(this.riItems(), this.riMessage);
    this.riProblem.set(problem);
    if (problem !== null || !this.access.canRequestInfo || !this.reviewable()) return;
    this.run(this.api.requestInfo(this.id, requestInfoBody(this.riItems(), this.riMessage)), S.RI_SENT, () => {
      this.riItems.set([]);
      this.riMessage = '';
    });
  }

  saveNote(): void {
    const note = this.noteText.trim();
    if (!note || !this.access.canAddNote) return;
    this.run(this.api.addNote(this.id, note), S.NOTE_SAVED, () => (this.noteText = ''));
  }

  openReject(): void {
    this.rejectProblem.set(null);
    this.showReject.set(true);
  }

  confirmApprove(): void {
    if (!this.canApproveNow()) return;
    this.run(this.api.approve(this.id, this.approveNote.trim()), S.APPROVED_MSG, () => {
      this.showApprove.set(false);
      this.approveNote = '';
      this.focusHeading();
    });
  }

  confirmReject(): void {
    const a = this.app();
    if (!a || !this.access.canDecide || !isUndecided(a.status)) return;
    const problem = validateReason(this.rejectReason);
    this.rejectProblem.set(problem);
    if (problem !== null) return;
    this.run(this.api.reject(this.id, { reasonCode: this.rejectCode, reason: this.rejectReason.trim() }), S.REJECTED_MSG, () => {
      this.showReject.set(false);
      this.rejectReason = '';
      this.focusHeading();
    });
  }

  private openReviewReject(target: ReviewRejectTarget): void {
    this.reviewRejectReason = '';
    this.reviewRejectProblem.set(null);
    this.reviewReject.set(target);
  }

  /**
   * Sends one mutation; on success runs `done`, announces `message` and re-reads the application
   * so the screen shows the server's state. A refusal is shown in the server's terms and nothing
   * on screen changes.
   */
  private run(call: Observable<unknown>, message: string, done?: () => void): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.errorMsg.set('');
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        done?.();
        this.announce(message);
        this.reload(true);
      },
      error: (err: unknown) => {
        this.busy.set(false);
        this.statusMsg.set('');
        this.errorMsg.set(applicationErrorMessage(err));
      },
    });
  }

  private resetForms(): void {
    this.statusMsg.set('');
    this.errorMsg.set('');
    this.riItems.set([]);
    this.riProblem.set(null);
    this.riMessage = '';
    this.noteText = '';
    this.approveNote = '';
    this.rejectReason = '';
    this.showApprove.set(false);
    this.showReject.set(false);
    this.previewTarget.set(null);
    this.reviewReject.set(null);
  }

  private announce(message: string): void {
    this.errorMsg.set('');
    this.statusMsg.set(message);
  }

  /**
   * A decision swaps the layout, removing the button that opened the dialog, so the dialog's own
   * focus return has nowhere to go. Land focus on the applicant heading instead of the body.
   */
  private focusHeading(): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('#applicant-name')?.focus());
  }
}
