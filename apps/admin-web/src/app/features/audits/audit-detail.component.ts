/**
 * Audit Management → Audit Details & Farmer Records (design 76). UI ONLY.
 *
 * Route: `/audits/:id` (AUDIT_ROUTES.detail). Reads `:id` (AUDIT_ROUTE_PARAMS.id) and falls back to
 * AUD-2026-0058 (design 76) when the param is missing, so the screen never errors.
 *
 * Data: `mockAuditById(id)` (audit.mock.ts) for the audit / farmer / farm, `mockAuditDetailExtras(id)`
 * (audit-detail.mock.ts) for documents, checklist, certifications, previous audits and the timeline.
 * When integrated: `GET /admin/audits/{id}`, `GET /admin/farmers/{id}`, `/documents`,
 * `/admin/certifications?farmerId=` — see the mock file headers.
 *
 * Layout switch: this template is the UPCOMING layout (design 76) and is also used for unknown ids.
 * Every other status renders <tohfa-audit-detail-full> (design 94, audit-detail-full.component.ts)
 * instead — see `auditDetailUsesFullLayout` in audit-detail-full.mock.ts.
 *
 * Links: tab "Inspection & Findings" → AUDIT_ROUTES.findings(id); "Start Audit" →
 * AUDIT_ROUTES.inspection(id); "Open farmer profile" → /farmers (the farmers list — the audit mock has
 * no farmer UUID to deep-link with). Inert (no design): "Edit audit schedule".
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { AuditDetailFullComponent } from './audit-detail-full.component';
import { auditDetailUsesFullLayout } from './audit-detail-full.mock';
import { AUDIT_DETAIL_STRINGS as D } from './audit-detail.strings';
import {
  AUDIT_PROFILE_STATUS_TONE,
  AUDIT_RECORD_STATUS_TONE,
  mockAuditDetailExtras,
  type AuditChecklistKind,
  type AuditDetailDocumentKind,
  type AuditFarmerProfileStatus,
  type AuditRecordStatus,
  type AuditTimelineEntry,
} from './audit-detail.mock';
import { formatAuditDate, formatAuditDateTime24 } from './audit-format';
import { AUDIT_ROUTE_PARAMS, AUDIT_ROUTES } from './audit-nav';
import {
  AUDIT_STATUS_META,
  AUDIT_TYPE_LABEL,
  auditStatusLabel,
  auditStatusPillClass,
  auditToneClass,
} from './audit-presentation';
import { AUDIT_SHARED_STYLES } from './audit-shared.styles';
import { mockAuditById } from './audit.mock';
import { AUDIT_STRINGS as S } from './audit.strings';

/** Design 76's audit, used when the route carries no id. */
export const AUDIT_DETAIL_DEFAULT_ID = 'AUD-2026-0058';

const DOCUMENT_LABEL: Readonly<Record<AuditDetailDocumentKind, string>> = {
  IDENTITY_PROOF: D.DOC_IDENTITY_PROOF,
  ADDRESS_PROOF: D.DOC_ADDRESS_PROOF,
  LAND_OWNERSHIP_PROOF: D.DOC_LAND_OWNERSHIP_PROOF,
  FMB_SKETCH: D.DOC_FMB_SKETCH,
  SOIL_REPORT: D.DOC_SOIL_REPORT,
};

const CHECKLIST_LABEL: Readonly<Record<AuditChecklistKind, string>> = {
  FARMER_PROFILE: D.CHECK_FARMER_PROFILE,
  FARM_DETAILS: D.CHECK_FARM_DETAILS,
  FMB_SKETCH: D.CHECK_FMB_SKETCH,
  LAND_OWNERSHIP_PROOF: D.CHECK_LAND_OWNERSHIP_PROOF,
  CERTIFICATIONS: D.CHECK_CERTIFICATIONS,
  SOIL_REPORT: D.CHECK_SOIL_REPORT,
};

const RECORD_STATUS_LABEL: Readonly<Record<AuditRecordStatus, string>> = {
  SUBMITTED: D.RECORD_SUBMITTED,
  NOT_SUBMITTED: D.RECORD_NOT_SUBMITTED,
};

const PROFILE_STATUS_LABEL: Readonly<Record<AuditFarmerProfileStatus, string>> = {
  ACTIVE: D.PROFILE_ACTIVE,
  PENDING: D.PROFILE_PENDING,
  DISABLED: D.PROFILE_DISABLED,
};

interface LabelledPill {
  readonly label: string;
  readonly pillLabel: string;
  readonly pillClass: string;
}

interface TimelineView {
  readonly when: string;
  readonly title: string;
  readonly description: string;
}

@Component({
  selector: 'tohfa-audit-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AuditDetailFullComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    AUDIT_SHARED_STYLES,
    `
      .detail-header {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
      }
      .detail-header-top {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-14);
      }
      .detail-title-group {
        display: flex;
        align-items: center;
        gap: var(--space-10);
      }
      .back-square {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: 34px;
        height: 34px;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        text-decoration: none;
        transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
      }
      .back-square:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .back-square:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .back-square .material-symbols-outlined {
        font-size: 18px;
      }
      .detail-title-tile {
        width: 34px;
        height: 34px;
        border-radius: var(--r-sm);
      }
      .detail-title-tile .material-symbols-outlined {
        font-size: 18px;
      }
      .detail-title {
        font-size: 20px;
      }
      .head-pills {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-8);
      }
      .head-meta {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        align-items: center;
        gap: var(--space-12) var(--space-24);
        margin: 0;
        min-width: 0;
      }
      .head-meta-item {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        min-width: 0;
      }
      .head-meta-item .material-symbols-outlined {
        font-size: 17px;
        color: var(--tohfa-slate);
      }
      .head-meta-label {
        margin: 0;
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
        text-transform: uppercase;
        letter-spacing: 0.02em;
        white-space: nowrap;
      }
      .head-meta-value {
        margin: 0;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        overflow-wrap: anywhere;
      }
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-10);
      }
      .tabs .audit-btn {
        min-height: 38px;
        padding: 8px 16px;
        border-radius: 10px;
      }
      .tab-active {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .tab-active:hover {
        background: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .detail-cols {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: var(--space-14);
        align-items: stretch;
      }
      .detail-col {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        min-width: 0;
      }
      .detail-card {
        display: flex;
        flex-direction: column;
      }
      .detail-card.fill-col {
        flex: 1;
      }
      .detail-card .audit-card-head {
        min-height: 40px;
        padding: 10px 16px;
        color: var(--tohfa-brown);
      }
      .detail-card .audit-card-head .material-symbols-outlined {
        color: var(--tohfa-brown);
      }
      .detail-card .audit-card-body {
        flex: 1;
        display: flex;
        flex-direction: column;
      }
      .detail-card .audit-empty {
        flex: 1;
        justify-content: center;
        padding: var(--space-16) var(--space-8);
      }
      .detail-card .audit-empty-icon {
        color: var(--tohfa-muted);
      }
      .audit-kv-label {
        flex: none;
      }
      .audit-kv-value {
        min-width: 0;
        max-width: 62%;
        overflow-wrap: anywhere;
      }
      .audit-kv-value.is-muted {
        color: var(--tohfa-muted);
        font-weight: var(--fw-semi);
      }
      .detail-footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-12);
        padding-top: var(--space-4);
      }
      .detail-footer .audit-btn {
        min-height: 40px;
        padding: 8px 18px;
        border-radius: 10px;
      }
      .stack {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: var(--space-4);
      }
      .card-link {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        margin-top: var(--space-14);
        color: var(--tohfa-amber);
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
        text-decoration: none;
        border-radius: var(--r-xs);
      }
      .card-link:hover {
        color: var(--tohfa-brown);
      }
      .card-link:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .card-link .material-symbols-outlined {
        font-size: var(--icon-row-action);
      }
      .row-list {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .row-list li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        padding: var(--space-10) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }
      .row-list.no-dividers li {
        padding: 7px 0;
        border-bottom: none;
      }
      .row-list li:first-child {
        padding-top: 0;
      }
      .row-list li:last-child {
        padding-bottom: 0;
        border-bottom: none;
      }
      .row-sub {
        display: block;
        font-size: var(--fs-cap);
        font-weight: var(--fw-medium);
        color: var(--tohfa-slate);
      }
      .timeline {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .timeline li {
        position: relative;
        padding-left: var(--space-18);
      }
      .timeline li::before {
        content: '';
        position: absolute;
        left: 0;
        top: var(--space-4);
        width: var(--space-8);
        height: var(--space-8);
        border-radius: var(--r-circle);
        background: var(--tohfa-amber);
      }
      .timeline-when {
        display: block;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .timeline-title {
        display: block;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }
      .timeline-desc {
        display: block;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .schedule-backdrop {
        position: fixed;
        inset: 0;
        z-index: 40;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-16);
        background: rgba(29, 36, 32, 0.35);
      }
      .schedule-dialog {
        width: 100%;
        max-width: 480px;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
        box-shadow: 0 20px 40px rgba(0, 0, 0, 0.14);
      }
      .schedule-dialog-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-14) var(--space-16);
        background: var(--tohfa-amber-tint);
        border-bottom: var(--border-divider);
      }
      .schedule-dialog-title {
        margin: 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-xbold);
        color: var(--tohfa-brown);
      }
      .schedule-dialog-close {
        border: none;
        background: none;
        color: var(--tohfa-ink);
        cursor: pointer;
        font-size: 16px;
        line-height: 1;
      }
      .schedule-dialog-body {
        display: flex;
        flex-direction: column;
        gap: var(--space-12);
        padding: var(--space-16);
      }
      .schedule-dialog-foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-10);
        padding: var(--space-12) var(--space-16);
        border-top: var(--border-divider);
        background: var(--tohfa-page);
      }
      @media (max-width: 1200px) {
        .detail-cols {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
      @media (max-width: 640px) {
        .detail-cols {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    @if (useFullLayout()) {
    <tohfa-audit-detail-full [auditId]="auditId()" />
    } @else {
    <header class="detail-header">
      <div class="detail-header-top">
        <div class="detail-title-group">
          <a class="back-square" routerLink="/audits/schedule" aria-label="Back to Audit Schedule">
            <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          </a>
          <span class="audit-title-tile detail-title-tile" aria-hidden="true">
            <span class="material-symbols-outlined">assignment</span>
          </span>
          <h1 class="audit-title detail-title">{{ D.TITLE }}</h1>
        </div>

        <dl class="head-meta" [attr.aria-label]="D.HEADER_META_REGION">
          <div class="head-meta-item">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>
            <div>
              <dt class="head-meta-label">{{ D.META_FARMER }}</dt>
              <dd class="head-meta-value">{{ audit().farmerName }}</dd>
            </div>
          </div>
          <div class="head-meta-item">
            <span class="material-symbols-outlined" aria-hidden="true">landscape</span>
            <div>
              <dt class="head-meta-label">{{ D.META_FARM }}</dt>
              <dd class="head-meta-value">{{ audit().farmName }}</dd>
            </div>
          </div>
          <div class="head-meta-item">
            <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
            <div>
              <dt class="head-meta-label">{{ D.META_SCHEDULED }}</dt>
              <dd class="head-meta-value">{{ scheduled() }}</dd>
            </div>
          </div>
          <div class="head-meta-item">
            <span class="material-symbols-outlined" aria-hidden="true">fact_check</span>
            <div>
              <dt class="head-meta-label">{{ D.META_AUDIT_TYPE }}</dt>
              <dd class="head-meta-value">{{ typeLabel() }}</dd>
            </div>
          </div>
        </dl>
      </div>

      <div class="head-pills">
        <span class="tohfa-badge tohfa-badge-info">{{ audit().id }}</span>
        <span [class]="statusPill()">{{ statusLabel() }}</span>
      </div>
    </header>

    <nav class="tabs" [attr.aria-label]="D.TABS_LABEL">
      <a
        class="tohfa-btn tab-active audit-btn"
        aria-current="page"
        [routerLink]="routes.detail(audit().id)"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ D.TAB_DETAILS }}
      </a>
      <a class="tohfa-btn audit-btn-outline audit-btn" [routerLink]="routes.findings(audit().id)">
        <span class="material-symbols-outlined icon" aria-hidden="true">fact_check</span>{{ D.TAB_FINDINGS }}
      </a>
    </nav>

    <div class="detail-cols">
      <!-- Column 1: Audit Information -->
      <div class="detail-col">
        <section class="audit-card detail-card fill-col" aria-labelledby="ad-info">
          <h2 class="audit-card-head" id="ad-info">
            <span class="material-symbols-outlined" aria-hidden="true">info</span>{{ D.CARD_AUDIT_INFO }}
          </h2>
          <div class="audit-card-body">
            <dl class="audit-kv">
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.AUDIT_ID }}</dt>
                <dd class="audit-kv-value">{{ audit().id }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.STATUS }}</dt>
                <dd class="audit-kv-value" [ngClass]="'tone-fg-' + statusTone()">{{ statusLabel() }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.AUDIT_TYPE }}</dt>
                <dd class="audit-kv-value">{{ typeLabel() }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.SCHEDULED_DATE }}</dt>
                <dd class="audit-kv-value">{{ scheduled() }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.ASSIGNED_AUDITOR }}</dt>
                <dd class="audit-kv-value">{{ audit().auditorName }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.AUDIT_PURPOSE }}</dt>
                <dd class="audit-kv-value">{{ audit().purpose ?? S.DASH }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.DURATION }}</dt>
                <dd class="audit-kv-value">{{ duration() }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.SUPPORTING_PARTICIPANTS }}</dt>
                <dd class="audit-kv-value" [class.is-muted]="audit().supportingParticipants.length === 0">
                  {{ participants() }}
                </dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.LAST_UPDATED }}</dt>
                <dd class="audit-kv-value">{{ lastUpdated() }}</dd>
              </div>
            </dl>
          </div>
        </section>
      </div>

      <!-- Column 2: Farmer Profile -> Certifications -> Previous Audits -->
      <div class="detail-col">
        <section class="audit-card detail-card" aria-labelledby="ad-farmer">
          <h2 class="audit-card-head" id="ad-farmer">
            <span class="material-symbols-outlined" aria-hidden="true">person</span>{{ D.CARD_FARMER_PROFILE }}
          </h2>
          <div class="audit-card-body">
            <dl class="audit-kv">
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.FARMER_NAME }}</dt>
                <dd class="audit-kv-value">{{ audit().farmerName }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.FARMER_ID }}</dt>
                <dd class="audit-kv-value">{{ audit().farmerCode }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.FARMING_TYPE }}</dt>
                <dd class="audit-kv-value">{{ audit().farmingType ?? S.DASH }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.ZONE }}</dt>
                <dd class="audit-kv-value">{{ audit().zone }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.REGISTERED }}</dt>
                <dd class="audit-kv-value">{{ registered() }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.CONTACT }}</dt>
                <dd class="audit-kv-value">{{ audit().phone ?? S.DASH }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.PROFILE_STATUS }}</dt>
                <dd class="audit-kv-value">
                  <span [class]="profilePill().pillClass">{{ profilePill().pillLabel }}</span>
                </dd>
              </div>
            </dl>
            <a class="card-link" routerLink="/farmers">
              <span class="material-symbols-outlined" aria-hidden="true">open_in_new</span>{{ D.OPEN_FARMER_PROFILE }}
            </a>
          </div>
        </section>

        <section class="audit-card detail-card" aria-labelledby="ad-certs">
          <h2 class="audit-card-head" id="ad-certs">
            <span class="material-symbols-outlined" aria-hidden="true">verified</span>{{ D.CARD_CERTIFICATIONS }}
          </h2>
          <div class="audit-card-body">
            <ul class="row-list" *ngIf="extras().certifications.length > 0; else noCerts">
              <li *ngFor="let c of extras().certifications">
                <span>
                  {{ c.name }}
                  <span class="row-sub">{{ D.CERT_VALID_UNTIL }} {{ date(c.validUntil) }}</span>
                </span>
              </li>
            </ul>
            <ng-template #noCerts>
              <div class="audit-empty">
                <span class="material-symbols-outlined audit-empty-icon" aria-hidden="true">description</span>
                <p class="audit-empty-title">{{ D.CERTIFICATIONS_EMPTY }}</p>
                <p class="audit-empty-hint">{{ D.CERTIFICATIONS_EMPTY_HINT }}</p>
              </div>
            </ng-template>
          </div>
        </section>

        <section class="audit-card detail-card fill-col" aria-labelledby="ad-previous">
          <h2 class="audit-card-head" id="ad-previous">
            <span class="material-symbols-outlined" aria-hidden="true">history</span>{{ D.CARD_PREVIOUS_AUDITS }}
          </h2>
          <div class="audit-card-body">
            <ul class="row-list" *ngIf="extras().previousAudits.length > 0; else noPrevious">
              <li *ngFor="let p of extras().previousAudits">
                <span>
                  {{ p.id }}
                  <span class="row-sub">{{ date(p.completedOn) }}</span>
                </span>
                <span>{{ D.previousScore(p.totalScore) }}</span>
              </li>
            </ul>
            <ng-template #noPrevious>
              <div class="audit-empty">
                <span class="material-symbols-outlined audit-empty-icon" aria-hidden="true">description</span>
                <p class="audit-empty-title">{{ D.PREVIOUS_EMPTY }}</p>
                <p class="audit-empty-hint">{{ D.PREVIOUS_EMPTY_HINT }}</p>
              </div>
            </ng-template>
          </div>
        </section>
      </div>

      <!-- Column 3: Farm & Land -> Documents -->
      <div class="detail-col">
        <section class="audit-card detail-card" aria-labelledby="ad-farm">
          <h2 class="audit-card-head" id="ad-farm">
            <span class="material-symbols-outlined" aria-hidden="true">landscape</span>{{ D.CARD_FARM_LAND }}
          </h2>
          <div class="audit-card-body">
            <dl class="audit-kv">
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.FARM_NAME }}</dt>
                <dd class="audit-kv-value">{{ audit().farmName }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.FARM_LOCATION }}</dt>
                <dd class="audit-kv-value">{{ audit().location }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.FARM_AREA }}</dt>
                <dd class="audit-kv-value">{{ area() }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.PLOT_COUNT }}</dt>
                <dd class="audit-kv-value">{{ audit().plotIds.length }}</dd>
              </div>
              <div class="audit-kv-row">
                <dt class="audit-kv-label">{{ D.PLOT_IDS }}</dt>
                <dd class="audit-kv-value">
                  <span class="stack" *ngIf="audit().plotIds.length > 0; else noPlots">
                    <span *ngFor="let p of audit().plotIds">{{ p }}</span>
                  </span>
                  <ng-template #noPlots>{{ S.DASH }}</ng-template>
                </dd>
              </div>
              <div class="audit-kv-row" *ngFor="let r of landRows()">
                <dt class="audit-kv-label">{{ r.label }}</dt>
                <dd class="audit-kv-value"><span [class]="r.pillClass">{{ r.pillLabel }}</span></dd>
              </div>
            </dl>
          </div>
        </section>

        <section class="audit-card detail-card fill-col" aria-labelledby="ad-docs">
          <h2 class="audit-card-head" id="ad-docs">
            <span class="material-symbols-outlined" aria-hidden="true">folder</span>{{ D.CARD_DOCUMENTS }}
          </h2>
          <div class="audit-card-body">
            <ul class="row-list">
              <li *ngFor="let d of documents()">
                <span>{{ d.label }}</span>
                <span [class]="d.pillClass">{{ d.pillLabel }}</span>
              </li>
            </ul>
          </div>
        </section>
      </div>

      <!-- Column 4: Pre-audit Checklist / Readiness -> Activity Timeline -->
      <div class="detail-col">
        <section class="audit-card detail-card" aria-labelledby="ad-checklist">
          <h2 class="audit-card-head" id="ad-checklist">
            <span class="material-symbols-outlined" aria-hidden="true">checklist</span>{{ D.CARD_CHECKLIST }}
          </h2>
          <div class="audit-card-body">
            <ul class="row-list no-dividers">
              <li *ngFor="let c of checklist()">
                <span>{{ c.label }}</span>
                <span [class]="c.pillClass">{{ c.pillLabel }}</span>
              </li>
            </ul>
          </div>
        </section>

        <section class="audit-card detail-card fill-col" aria-labelledby="ad-timeline">
          <h2 class="audit-card-head" id="ad-timeline">
            <span class="material-symbols-outlined" aria-hidden="true">timeline</span>{{ D.CARD_TIMELINE }}
          </h2>
          <div class="audit-card-body">
            <ol class="timeline" *ngIf="timeline().length > 0; else noTimeline">
              <li *ngFor="let t of timeline()">
                <span class="timeline-when">{{ t.when }}</span>
                <span class="timeline-title">{{ t.title }}</span>
                <span class="timeline-desc">{{ t.description }}</span>
              </li>
            </ol>
            <ng-template #noTimeline>
              <p class="audit-empty-hint">{{ D.TIMELINE_EMPTY }}</p>
            </ng-template>
          </div>
        </section>
      </div>
    </div>

    <div class="detail-footer" role="group" [attr.aria-label]="D.FOOTER_LABEL">
      <button
        type="button"
        class="tohfa-btn audit-btn-outline audit-btn"
        (click)="openEditScheduleModal()"
      >
        <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ D.EDIT_SCHEDULE }}
      </button>
      <a class="tohfa-btn tohfa-btn-primary audit-btn" [routerLink]="routes.inspection(audit().id)">
        <span class="material-symbols-outlined icon" aria-hidden="true">play_arrow</span>{{ D.START_AUDIT }}
      </a>
    </div>

    @if (showEditScheduleModal()) {
      <div class="schedule-backdrop" (click)="showEditScheduleModal.set(false)">
        <div class="schedule-dialog" (click)="$event.stopPropagation()">
          <div class="schedule-dialog-head">
            <h3 class="schedule-dialog-title">{{ D.EDIT_SCHEDULE }} · {{ audit().id }}</h3>
            <button type="button" class="schedule-dialog-close" (click)="showEditScheduleModal.set(false)" aria-label="Close">✕</button>
          </div>
          <div class="schedule-dialog-body">
            <div class="audit-field">
              <label class="audit-label">{{ D.SCHEDULED_DATE }}</label>
              <input type="text" class="audit-control" [(ngModel)]="scheduleDraft.scheduledAt" placeholder="YYYY-MM-DDTHH:mm:00Z" />
            </div>
            <div class="audit-field">
              <label class="audit-label">{{ D.ASSIGNED_AUDITOR }}</label>
              <input type="text" class="audit-control" [(ngModel)]="scheduleDraft.auditorName" />
            </div>
            <div class="audit-field">
              <label class="audit-label">{{ D.DURATION }} (min)</label>
              <input type="number" min="15" class="audit-control" [(ngModel)]="scheduleDraft.durationMinutes" />
            </div>
            <div class="audit-field">
              <label class="audit-label">{{ D.AUDIT_PURPOSE }}</label>
              <input type="text" class="audit-control" [(ngModel)]="scheduleDraft.purpose" />
            </div>
          </div>
          <div class="schedule-dialog-foot">
            <button type="button" class="tohfa-btn audit-btn-outline" (click)="showEditScheduleModal.set(false)">Cancel</button>
            <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="saveScheduleEdits()">Save Schedule</button>
          </div>
        </div>
      </div>
    }
    }
  `,
})
export class AuditDetailComponent {
  readonly S = S;
  readonly D = D;
  readonly routes = AUDIT_ROUTES;

  private readonly route = inject(ActivatedRoute);

  /** The audit id from `:id`, or design 76's audit. */
  readonly auditId = toSignal(
    this.route.paramMap.pipe(map((p) => p.get(AUDIT_ROUTE_PARAMS.id) || AUDIT_DETAIL_DEFAULT_ID)),
    {
      initialValue:
        this.route.snapshot.paramMap.get(AUDIT_ROUTE_PARAMS.id) || AUDIT_DETAIL_DEFAULT_ID,
    },
  );

  /** UPCOMING / unknown ids keep this layout (design 76); every other status → design 94. */
  readonly useFullLayout = computed(() => auditDetailUsesFullLayout(this.auditId()));

  readonly showEditScheduleModal = signal(false);
  private readonly scheduleOverride = signal<{
    auditId: string;
    scheduledAt: string;
    auditorName: string;
    durationMinutes: number | null;
    purpose: string | null;
  } | null>(null);

  scheduleDraft: {
    scheduledAt: string;
    auditorName: string;
    durationMinutes: number | null;
    purpose: string;
  } = {
    scheduledAt: '',
    auditorName: '',
    durationMinutes: 120,
    purpose: '',
  };

  readonly audit = computed(() => {
    const base = mockAuditById(this.auditId());
    const ov = this.scheduleOverride();
    if (ov && ov.auditId === base.id) {
      return {
        ...base,
        scheduledAt: ov.scheduledAt || base.scheduledAt,
        auditorName: ov.auditorName || base.auditorName,
        durationMinutes: ov.durationMinutes,
        purpose: ov.purpose,
      };
    }
    return base;
  });
  readonly extras = computed(() => mockAuditDetailExtras(this.auditId()));

  readonly statusLabel = computed(() => auditStatusLabel(this.audit().status));
  readonly statusTone = computed(() => AUDIT_STATUS_META[this.audit().status].tone);
  readonly statusPill = computed(() => auditStatusPillClass(this.audit().status));
  readonly statusPillDense = computed(() => auditStatusPillClass(this.audit().status, true));

  openEditScheduleModal(): void {
    const a = this.audit();
    this.scheduleDraft = {
      scheduledAt: a.scheduledAt,
      auditorName: a.auditorName,
      durationMinutes: a.durationMinutes,
      purpose: a.purpose ?? '',
    };
    this.showEditScheduleModal.set(true);
  }

  saveScheduleEdits(): void {
    const a = this.audit();
    this.scheduleOverride.set({
      auditId: a.id,
      scheduledAt: this.scheduleDraft.scheduledAt.trim() || a.scheduledAt,
      auditorName: this.scheduleDraft.auditorName.trim() || a.auditorName,
      durationMinutes:
        this.scheduleDraft.durationMinutes === null || Number.isNaN(Number(this.scheduleDraft.durationMinutes))
          ? null
          : Number(this.scheduleDraft.durationMinutes),
      purpose: this.scheduleDraft.purpose.trim() || null,
    });
    this.showEditScheduleModal.set(false);
  }
  readonly typeLabel = computed(() => AUDIT_TYPE_LABEL[this.audit().type]);
  readonly scheduled = computed(() => formatAuditDateTime24(this.audit().scheduledAt));

  readonly duration = computed(() => {
    const m = this.audit().durationMinutes;
    return m === null ? S.DASH : S.minutes(m);
  });

  readonly participants = computed(() => {
    const p = this.audit().supportingParticipants;
    return p.length === 0 ? S.NONE : p.join(', ');
  });

  readonly lastUpdated = computed(() => {
    const a = this.audit();
    return a.lastUpdatedAt === null
      ? S.DASH
      : D.lastUpdated(formatAuditDateTime24(a.lastUpdatedAt), a.lastUpdatedBy);
  });

  readonly registered = computed(() => {
    const r = this.extras().registeredOn;
    return r === null ? S.DASH : formatAuditDate(r);
  });

  readonly area = computed(() => {
    const a = this.audit().areaAcres;
    return a === null ? S.DASH : D.acres(a);
  });

  readonly profilePill = computed<LabelledPill>(() => {
    const s = this.extras().profileStatus;
    return {
      label: D.PROFILE_STATUS,
      pillLabel: PROFILE_STATUS_LABEL[s],
      pillClass: auditToneClass(AUDIT_PROFILE_STATUS_TONE[s], true),
    };
  });

  readonly landRows = computed<readonly LabelledPill[]>(() => {
    const e = this.extras();
    return [recordPill(D.FMB_SKETCH, e.fmbSketch), recordPill(D.LAND_OWNERSHIP_PROOF, e.landOwnershipProof)];
  });

  readonly documents = computed<readonly LabelledPill[]>(() =>
    this.extras().documents.map((d) => recordPill(DOCUMENT_LABEL[d.kind], d.status)),
  );

  readonly checklist = computed<readonly LabelledPill[]>(() =>
    this.extras().checklist.map((c) => recordPill(CHECKLIST_LABEL[c.kind], c.status)),
  );

  readonly timeline = computed<readonly TimelineView[]>(() =>
    this.extras().timeline.map((t) => this.timelineView(t)),
  );

  date(iso: string): string {
    return formatAuditDate(iso);
  }

  private timelineView(t: AuditTimelineEntry): TimelineView {
    const when = formatAuditDateTime24(t.at);
    switch (t.kind) {
      case 'FARMER_REGISTERED':
        return { when, title: D.EVENT_FARMER_REGISTERED, description: D.EVENT_FARMER_REGISTERED_DESC };
      case 'FARM_PROFILE_CREATED':
        return { when, title: D.EVENT_FARM_PROFILE_CREATED, description: D.EVENT_FARM_PROFILE_CREATED_DESC };
      case 'AUDIT_SCHEDULED':
        return {
          when,
          title: D.EVENT_AUDIT_SCHEDULED,
          description: D.eventAuditScheduledDesc(t.actor ?? S.DASH, this.scheduled()),
        };
    }
  }
}

function recordPill(label: string, status: AuditRecordStatus): LabelledPill {
  return {
    label,
    pillLabel: RECORD_STATUS_LABEL[status],
    pillClass: auditToneClass(AUDIT_RECORD_STATUS_TONE[status], true),
  };
}
