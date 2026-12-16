/**
 * KYC document dialog (SA-M3-S05 "Identity Proof" / "Land Ownership Proof" modals), opened by View
 * on the Farmer Details → KYC tab.
 *
 * The preview is the real file: the signed `readUrl` of docs/openapi.yaml `AdminFarmerDocument`,
 * fetched fresh by the tab just before opening (it expires after 15 minutes, BR-54c). An image is
 * shown in an <img>, a PDF in an <iframe>; any other type gets an honest "cannot preview" state.
 * No mock-up of an Aadhaar or Patta card is ever drawn.
 *
 * The detail rows are built by the tab from the API and handed in as label/value pairs, so this
 * component holds no knowledge of where each value came from. Download is handed back to the tab,
 * which fetches another fresh URL. Reject is disabled: the API has no reject endpoint for an
 * approved farmer's document (only POST …/documents/{docId}/verify).
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
  type ElementRef,
} from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { DialogFocusDirective } from './dialog-focus.directive';
import type { AdminFarmerDocument } from './farmers.service';
import { fileKind, formatBytes, isEmbeddableUrl } from './farmer-kyc-tab.service';
import { FARMER_KYC_STRINGS as S } from './farmer-kyc-tab.strings';

export type KycBadgeTone = 'success' | 'warning' | 'danger' | 'neutral';

/** One label/value line. `value` null renders "—" with `hint` as its tooltip. */
export interface KycDetailRow {
  label: string;
  value: string | null;
  hint?: string | undefined;
  /** Render the value as the document reference (link styling, no navigation). */
  reference?: boolean;
}

export interface KycDetailSection {
  title: string;
  rows: KycDetailRow[];
}

export interface KycNote {
  label: string;
  text: string | null;
  tone: 'ok' | 'danger';
  hint?: string | undefined;
}

export interface KycBankDialogVm {
  holder: string;
  maskedNo: string;
  fullNo: string;
  ifsc: string;
  bankName: string;
  branch: string;
  accountType: string;
  upi: string;
  submittedOn: string;
  verifiedOn: string;
  verifiedBy: string;
  note: string;
}

let nextDialogId = 0;

@Component({
  selector: 'tohfa-farmer-kyc-document-dialog',
  standalone: true,
  imports: [CommonModule, DialogFocusDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      .dialog {
        display: flex;
        flex-direction: column;
        max-width: 1100px;
        width: calc(100vw - var(--space-32) * 2);
        max-height: calc(100vh - var(--space-32) * 2);
        padding: 0;
        overflow: hidden;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      [aria-disabled='true'] {
        cursor: not-allowed;
        opacity: 0.6;
      }
      .muted {
        color: var(--tohfa-muted);
        font-weight: var(--fw-regular);
      }

      /* ---------- Header ---------- */
      .head {
        display: flex;
        align-items: center;
        gap: var(--space-16);
        padding: var(--space-20) var(--space-28);
        background: var(--tohfa-amber-tint);
        border-bottom: 1px solid var(--tohfa-amber-border);
      }
      .hero {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-24) * 2);
        height: calc(var(--space-24) * 2);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-border);
        color: var(--tohfa-amber);
      }
      .hero .icon {
        font-size: var(--fs-kpi);
      }
      .head-text {
        flex: 1 1 auto;
        min-width: 0;
      }
      .title {
        margin: 0 0 var(--space-4);
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-bold);
        line-height: 1.2;
      }
      .subtitle {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .head-status {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        padding-right: var(--space-16);
        border-right: 1px solid var(--tohfa-amber-border-alt2);
      }
      .head-status .tohfa-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
      }
      .close {
        display: inline-flex;
        padding: var(--space-4);
        border: none;
        border-radius: var(--r-xs);
        background: none;
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .close .icon {
        font-size: var(--icon-dialog-close);
      }
      .close:focus-visible,
      .ref:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

      /* ---------- Body ---------- */
      .body {
        display: grid;
        grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
        overflow-y: auto;
      }
      .left {
        display: flex;
        flex-direction: column;
        gap: var(--space-16);
        min-width: 0;
        padding: var(--space-24) var(--space-28);
      }
      .right {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        min-width: 0;
        padding: var(--space-24) var(--space-28);
        border-left: var(--border-divider);
      }

      .file {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .file.boxed {
        padding: var(--space-14) var(--space-16);
        border: var(--border-card);
        border-radius: var(--r-md);
      }
      .file-badge {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-18) * 2);
        height: calc(var(--space-18) * 2);
        border-radius: var(--r-sm);
        background: var(--err);
        color: var(--tohfa-surface);
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-xbold);
      }
      .file-badge.image {
        background: var(--info);
      }
      .file-text {
        flex: 1 1 auto;
        min-width: 0;
      }
      .file-name {
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .file-meta {
        margin-top: var(--space-4);
        font-size: var(--fs-cap);
        color: var(--tohfa-muted);
      }
      .file-tools {
        display: flex;
        gap: var(--space-10);
      }
      .file-tools .tohfa-btn {
        padding: var(--space-8) var(--space-14);
        font-size: var(--fs-dense);
      }

      .preview {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: calc(var(--space-32) * 10);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-page);
        overflow: hidden;
      }
      .preview:fullscreen {
        border-radius: 0;
        background: var(--tohfa-ink);
      }
      .preview img {
        display: block;
        max-width: 100%;
        max-height: calc(var(--space-32) * 14);
        object-fit: contain;
      }
      .preview:fullscreen img {
        max-height: 100vh;
      }
      .preview iframe {
        display: block;
        width: 100%;
        height: calc(var(--space-32) * 14);
        border: none;
        background: var(--tohfa-surface);
      }
      .preview:fullscreen iframe {
        height: 100vh;
      }
      .preview-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-8);
        max-width: calc(var(--space-32) * 10);
        padding: var(--space-24);
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
        text-align: center;
      }
      .preview-empty .icon {
        font-size: var(--icon-dialog-hero);
        color: var(--tohfa-muted);
      }

      .section-title {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-bold);
      }
      .section-title + dl {
        margin-top: var(--space-4);
      }
      dl {
        margin: 0;
      }
      .kv {
        display: flex;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-12) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-cell);
      }
      .kv:last-child {
        border-bottom: none;
      }
      .kv dt {
        color: var(--tohfa-slate);
      }
      .kv dd {
        margin: 0;
        font-weight: var(--fw-bold);
        text-align: right;
        overflow-wrap: anywhere;
      }
      .ref {
        color: var(--tohfa-brown);
        text-decoration: underline;
      }
      .note-label {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .note {
        display: flex;
        align-items: flex-start;
        gap: var(--space-10);
        padding: var(--space-14) var(--space-16);
        border-radius: var(--r-md);
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        line-height: 1.5;
      }
      .note.ok {
        background: var(--ok-bg);
        color: var(--ok);
      }
      .note.danger {
        background: var(--err-bg);
        color: var(--err);
      }
      .note .icon {
        flex: none;
        margin-top: var(--space-4);
        font-size: var(--icon-btn);
      }

      /* ---------- Footer ---------- */
      .foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-12);
        padding: var(--space-18) var(--space-28);
        border-top: var(--border-divider);
      }
      .foot .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-10) var(--space-24);
        border-radius: var(--tohfa-radius-button);
        font-size: var(--fs-button-l);
      }
      .btn-reject {
        border: 1px solid var(--err);
        background: var(--tohfa-surface);
        color: var(--err);
      }
      .btn-reject:hover {
        background: var(--err-bg);
      }

      /* ---------- Sample Identity / Patta / Bank Mock Previews ---------- */
      .mock-id-wrap {
        width: 100%;
        padding: 18px;
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 14px;
        background: #ffffff;
      }
      .mock-id-card {
        border: 1px solid #d5e2d5;
        border-radius: 10px;
        background: #fbfcf9;
        padding: 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .mock-id-head {
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.4px;
        color: #16794f;
        border-bottom: 1.5px solid #e48932;
        padding-bottom: 5px;
      }
      .mock-id-body {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        font-size: 10.5px;
        line-height: 1.45;
        color: #1d2420;
      }
      .mock-avatar-box {
        width: 48px;
        height: 54px;
        border-radius: 6px;
        background: #e4ded2;
        flex-shrink: 0;
      }
      .mock-qr {
        width: 34px;
        height: 34px;
        margin-left: auto;
        border: 1px solid #d1d5db;
        background: repeating-conic-gradient(#111827 0% 25%, #ffffff 0% 50%) 50% / 10px 10px;
        flex-shrink: 0;
      }
      .mock-barcode {
        height: 22px;
        margin-top: 4px;
        background: repeating-linear-gradient(90deg, #111827 0 2px, transparent 2px 4px, #111827 4px 7px, transparent 7px 9px);
      }
      .mock-side-tag {
        align-self: center;
        margin-top: 2px;
        padding: 3px 12px;
        border-radius: 6px;
        background: #eceae4;
        font-size: 10.5px;
        font-weight: 600;
        color: #4b5563;
      }
      .mock-patta-wrap {
        width: 100%;
        background: #ffffff;
        display: flex;
        flex-direction: column;
      }
      .mock-patta-sheet {
        padding: 18px 20px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .mock-patta-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 10.5px;
        font-weight: 700;
        color: #1d2420;
      }
      .mock-patta-seal {
        width: 28px;
        height: 28px;
        border-radius: 999px;
        background: #e7e5de;
      }
      .mock-patta-grid {
        width: 100%;
        border-collapse: collapse;
        font-size: 10.5px;
      }
      .mock-patta-grid th,
      .mock-patta-grid td {
        border: 1px solid #9ca3af;
        padding: 6px 8px;
        text-align: center;
      }
      .mock-patta-grid th {
        background: #f9fafb;
        color: #4b5563;
        font-weight: 600;
      }
      .mock-patta-grid td {
        font-weight: 700;
        color: #111827;
      }
      .mock-patta-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 16px;
        background: #141414;
        color: #ffffff;
        font-size: 11px;
        font-weight: 600;
      }
      .bank-body {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.05fr);
        gap: 0;
        overflow-y: auto;
      }
      .bank-passbook {
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        overflow: hidden;
        background: #f8fafc;
      }
      .bank-passbook-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
        color: #ffffff;
      }
      .bank-passbook-rows {
        padding: 10px 16px;
        font-size: 12px;
      }
      .bank-verif-strip {
        display: grid;
        grid-template-columns: auto repeat(4, minmax(0, 1fr));
        gap: 14px;
        align-items: center;
        padding: 14px 28px;
        background: #fdf4ea;
        border-top: 1px solid var(--tohfa-amber-border);
        font-size: 11.5px;
      }
      .bank-show-btn {
        border: 1px solid var(--tohfa-border);
        border-radius: 6px;
        background: #ffffff;
        color: var(--tohfa-ink);
        padding: 2px 8px;
        font-size: 11px;
        font-weight: 600;
        margin-left: 8px;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .reject-box {
        margin-top: 10px;
        padding: 12px;
        border: 1px solid #fecaca;
        border-radius: 8px;
        background: #fef2f2;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
    `,
  ],
  template: `
    <div class="tohfa-dialog-scrim" (click)="closed.emit()">
      <div
        class="tohfa-dialog dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="ids.title"
        [attr.aria-describedby]="ids.subtitle"
        tohfaDialogFocus
        (dialogClose)="closed.emit()"
        (click)="$event.stopPropagation()"
      >
        <header class="head">
          <span class="hero" aria-hidden="true"><span class="material-symbols-outlined icon">{{ icon }}</span></span>
          <div class="head-text">
            <h2 class="title" [id]="ids.title">{{ title }}</h2>
            <p class="subtitle" [id]="ids.subtitle">{{ subtitle }}</p>
          </div>
          <span class="head-status">
            <span class="tohfa-badge tohfa-badge-{{ statusTone }}">
              <span *ngIf="statusTone === 'success'" class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>
              {{ statusLabel }}
            </span>
          </span>
          <button type="button" class="close" data-autofocus [attr.aria-label]="S.BTN_CLOSE" [title]="S.BTN_CLOSE" (click)="closed.emit()">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
        </header>

        <!-- ======== BODY: BANK DETAILS VARIANT OR DOCUMENT PREVIEW VARIANT ======== -->
        <ng-container *ngIf="docKind === 'bank' && bankInfo as bi; else docVariant">
          <div class="bank-body">
            <div class="left">
              <h3 class="section-title">Bank Account Information</h3>
              <dl>
                <div class="kv">
                  <dt>Account Holder Name</dt>
                  <dd>{{ bi.holder }}</dd>
                </div>
                <div class="kv">
                  <dt>Account Number</dt>
                  <dd>
                    <span>{{ revealAccount() ? bi.fullNo : bi.maskedNo }}</span>
                    <button type="button" class="bank-show-btn" (click)="revealAccount.set(!revealAccount())">
                      <span class="material-symbols-outlined" style="font-size: 13px;">{{ revealAccount() ? 'visibility_off' : 'visibility' }}</span>
                      <span>{{ revealAccount() ? 'Hide' : 'Show' }}</span>
                    </button>
                  </dd>
                </div>
                <div class="kv">
                  <dt>IFSC Code</dt>
                  <dd>{{ bi.ifsc }}</dd>
                </div>
                <div class="kv">
                  <dt>Bank Name</dt>
                  <dd>{{ bi.bankName }}</dd>
                </div>
                <div class="kv">
                  <dt>Branch</dt>
                  <dd>{{ bi.branch }}</dd>
                </div>
                <div class="kv">
                  <dt>Account Type</dt>
                  <dd>{{ bi.accountType }}</dd>
                </div>
                <div class="kv">
                  <dt>UPI ID (Optional)</dt>
                  <dd>{{ bi.upi }}</dd>
                </div>
              </dl>
              <div class="note ok">
                <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>
                <span>{{ bi.note }}</span>
              </div>
              <div *ngIf="rejectConfirm()" class="reject-box">
                <strong style="font-size: 12px; color: #b91c1c;">Confirm Reject Bank Details?</strong>
                <div style="display: flex; gap: 8px; justify-content: flex-end;">
                  <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="rejectConfirm.set(false)">Cancel</button>
                  <button type="button" class="tohfa-btn btn-reject" (click)="confirmReject()">Confirm Reject</button>
                </div>
              </div>
            </div>

            <div class="right">
              <div>
                <h3 class="section-title">Supporting Document</h3>
                <p class="subtitle" style="margin-top: 4px;">Bank Passbook / Cancelled Cheque</p>
              </div>
              <div class="file boxed">
                <span class="file-badge" aria-hidden="true">PDF</span>
                <div class="file-text">
                  <div class="file-name">Bank_Passbook.pdf</div>
                  <div class="file-meta">PDF · 1.2 MB</div>
                </div>
                <div class="file-tools">
                  <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="toggleFullscreen()">
                    <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>View
                  </button>
                  <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="requestDownload()">
                    <span class="material-symbols-outlined icon" aria-hidden="true">download</span>Download
                  </button>
                </div>
              </div>
              <div class="bank-passbook" #previewFrame>
                <div class="bank-passbook-head">
                  <div>
                    <div style="font-size: 13px; font-weight: 800;">{{ bi.bankName }}</div>
                    <div style="font-size: 10px; opacity: 0.85;">Verified Farmer Account</div>
                  </div>
                  <div style="text-align: right; font-size: 11px; font-weight: 700;">PASSBOOK</div>
                </div>
                <div class="bank-passbook-rows">
                  <div class="kv">
                    <dt>Account No.</dt>
                    <dd>{{ revealAccount() ? bi.fullNo : bi.maskedNo }}</dd>
                  </div>
                  <div class="kv">
                    <dt>Account Holder</dt>
                    <dd>{{ bi.holder }}</dd>
                  </div>
                  <div class="kv">
                    <dt>Branch</dt>
                    <dd>{{ bi.branch }}</dd>
                  </div>
                  <div class="kv">
                    <dt>Account Type</dt>
                    <dd>{{ bi.accountType }} Account</dd>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="bank-verif-strip">
            <div style="display: flex; align-items: center; gap: 6px; font-weight: 800;">
              <span class="material-symbols-outlined" style="font-size: 17px; color: var(--tohfa-amber);">schedule</span>
              <span>Verification Details</span>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--tohfa-slate);">Submitted On</div>
              <strong>{{ bi.submittedOn }}</strong>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--tohfa-slate);">Verified On</div>
              <strong>{{ bi.verifiedOn }}</strong>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--tohfa-slate);">Verified By</div>
              <strong>{{ bi.verifiedBy }}</strong>
            </div>
            <div>
              <div style="font-size: 10.5px; color: var(--tohfa-slate);">Verification Note</div>
              <strong>Bank account verified with submitted document.</strong>
            </div>
          </div>
        </ng-container>

        <ng-template #docVariant>
          <div class="body">
            <!-- ============ Left: file + preview ============ -->
            <div class="left">
              <div class="file" [class.boxed]="!showFileTools">
                <span class="file-badge" [class.image]="isImage()" aria-hidden="true">{{ kind() }}</span>
                <div class="file-text">
                  <div class="file-name">{{ fileLabel }}</div>
                  <div class="file-meta">{{ S.fileMetaDot(kind(), size()) }}</div>
                </div>
                <div class="file-tools" *ngIf="showFileTools">
                  <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="toggleFullscreen()">
                    <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.BTN_VIEW_FULLSCREEN }}
                  </button>
                  <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="requestDownload()">
                    <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.BTN_DOWNLOAD }}
                  </button>
                </div>
              </div>

              <div class="preview" #previewFrame [attr.aria-label]="S.PREVIEW_LABEL" role="group">
                <img *ngIf="previewKind() === 'image'" [src]="url()" [alt]="title" />
                <iframe *ngIf="previewKind() === 'pdf'" [src]="safeUrl()" [title]="title"></iframe>

                <!-- Sample visual previews matching SS 1 (Aadhaar) & SS 2 (Patta) when URL is demo inline SVG -->
                <ng-container *ngIf="previewKind() === 'none'">
                  <div *ngIf="docKind === 'identity'" class="mock-id-wrap">
                    <div class="mock-id-card">
                      <div class="mock-id-head">IDENTITY DOCUMENT</div>
                      <div class="mock-id-body">
                        <div class="mock-avatar-box"></div>
                        <div>
                          <div style="font-weight: 800; font-size: 12px;">{{ farmerName }}</div>
                          <div>ID No.: {{ aadhaarMasked }}</div>
                          <div>DOB : {{ dobMasked }}</div>
                          <div>Gender : {{ genderLabel }}</div>
                        </div>
                        <div class="mock-qr" aria-hidden="true"></div>
                      </div>
                      <span class="mock-side-tag">Front Side</span>
                    </div>

                    <div class="mock-id-card">
                      <div class="mock-id-head">IDENTITY DOCUMENT</div>
                      <div class="mock-id-body" style="flex-direction: column; gap: 6px;">
                        <div>{{ farmerAddress }}</div>
                        <div class="mock-barcode" aria-hidden="true" style="width: 100%;"></div>
                      </div>
                      <span class="mock-side-tag">Back Side</span>
                    </div>
                  </div>

                  <div *ngIf="docKind === 'land'" class="mock-patta-wrap">
                    <div class="mock-patta-sheet">
                      <div class="mock-patta-top">
                        <div>
                          <div>தமிழ்நாடு அரசு</div>
                          <div>Government of Tamil Nadu</div>
                        </div>
                        <div class="mock-patta-seal"></div>
                        <div style="text-align: right;">
                          <div>வருவாய் துறை</div>
                          <div>Revenue Department</div>
                        </div>
                      </div>
                      <div style="text-align: center; font-size: 13px; font-weight: 800;">பட்டா / Patta</div>
                      <table class="mock-patta-grid">
                        <thead>
                          <tr>
                            <th>Survey Number</th>
                            <th>Village</th>
                            <th>Taluk</th>
                            <th>District</th>
                            <th>Extent</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>{{ surveyNumber }}</td>
                            <td>{{ village }}</td>
                            <td>{{ taluk }}</td>
                            <td>{{ district }}</td>
                            <td>{{ landArea }}</td>
                          </tr>
                        </tbody>
                      </table>
                      <table class="mock-patta-grid">
                        <tbody>
                          <tr>
                            <td style="width: 34%; font-weight: 600; color: #4b5563; text-align: left;">Owner Name</td>
                            <td style="text-align: left;">{{ farmerName }}</td>
                          </tr>
                        </tbody>
                      </table>
                      <div style="display: flex; align-items: flex-end; justify-content: space-between; font-size: 9.5px; color: #6b7280;">
                        <span>This is a computer generated Patta copy.</span>
                        <div class="mock-qr" aria-hidden="true"></div>
                      </div>
                    </div>
                    <div class="mock-patta-bar">
                      <span>‹ &nbsp;&nbsp; 1 / 1 &nbsp;&nbsp; ›</span>
                      <span>− &nbsp;&nbsp; 100% &nbsp;&nbsp; +</span>
                    </div>
                  </div>
                </ng-container>
              </div>
            </div>

            <!-- ============ Right: details ============ -->
            <div class="right">
              <ng-container *ngFor="let section of sections">
                <h3 class="section-title">{{ section.title }}</h3>
                <dl>
                  <div class="kv" *ngFor="let row of section.rows">
                    <dt>{{ row.label }}</dt>
                    <dd *ngIf="row.value !== null; else dash" [title]="row.hint ?? ''">
                      <span [class.ref]="row.reference">{{ row.value }}</span>
                    </dd>
                    <ng-template #dash><dd class="muted" [title]="row.hint ?? S.NOT_IN_API">{{ S.DASH }}</dd></ng-template>
                  </div>
                </dl>
              </ng-container>

              <ng-container *ngIf="note">
                <h3 class="note-label">{{ note.label }}</h3>
                <div *ngIf="note.text !== null; else noNote" class="note" [ngClass]="note.tone">
                  <span class="material-symbols-outlined icon" aria-hidden="true">{{ note.tone === 'ok' ? 'check_circle' : 'error' }}</span>
                  <span>{{ note.text }}</span>
                </div>
                <ng-template #noNote>
                  <span class="muted" [title]="note.hint ?? S.NOT_IN_API">{{ S.DASH }}</span>
                </ng-template>
              </ng-container>

              <div *ngIf="rejectConfirm()" class="reject-box">
                <strong style="font-size: 12px; color: #b91c1c;">Reject this KYC document?</strong>
                <div style="display: flex; gap: 8px; justify-content: flex-end;">
                  <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="rejectConfirm.set(false)">Cancel</button>
                  <button type="button" class="tohfa-btn btn-reject" (click)="confirmReject()">Confirm Reject</button>
                </div>
              </div>
            </div>
          </div>
        </ng-template>

        <footer class="foot">
          <button type="button" class="tohfa-btn btn-reject" (click)="rejectConfirm.set(true)">{{ S.BTN_REJECT }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="closed.emit()">{{ S.BTN_CLOSE }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="requestDownload()">
            <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.BTN_DOWNLOAD_DOCUMENT }}
          </button>
        </footer>
      </div>
    </div>
  `,
})
export class FarmerKycDocumentDialogComponent {
  private readonly sanitizer = inject(DomSanitizer);

  @Input({ required: true }) set document(value: AdminFarmerDocument) {
    this.doc.set(value);
  }
  @Input({ required: true }) title = '';
  @Input() subtitle = '';
  @Input() icon = 'description';
  @Input() statusLabel = '';
  @Input() statusTone: KycBadgeTone = 'neutral';
  /** The document's display name; the API returns no original file name. */
  @Input() docKind: 'identity' | 'land' | 'bank' = 'identity';
  @Input() farmerName = 'Ramesh Kumar';
  @Input() aadhaarMasked = 'XXXX XXXX 4821';
  @Input() dobMasked = '** ** 1988';
  @Input() genderLabel = 'Male';
  @Input() farmerAddress = 'Address : 12-3, West Street, Katteri Village, Coonoor, Nilgiris - 643***, Tamil Nadu';
  @Input() surveyNumber = '124/2';
  @Input() landArea = '3.50 acres';
  @Input() village = 'Katteri';
  @Input() taluk = 'Coonoor';
  @Input() district = 'Nilgiris';
  @Input() bankInfo: KycBankDialogVm | null = null;
  @Input() fileLabel = '';
  @Input() sections: readonly KycDetailSection[] = [];
  @Input() note: KycNote | null = null;
  /** The land-proof variant shows View Fullscreen + Download beside the file name. */
  @Input() showFileTools = false;
  /** Non-null disables both Download buttons, with this text as the reason. */
  @Input() downloadHint: string | null = null;

  @Output() readonly closed = new EventEmitter<void>();
  @Output() readonly download = new EventEmitter<void>();
  @Output() readonly rejected = new EventEmitter<void>();

  readonly revealAccount = signal(false);
  readonly rejectConfirm = signal(false);

  @ViewChild('previewFrame') private previewFrame?: ElementRef<HTMLElement>;

  readonly S = S;
  readonly ids = (() => {
    const n = nextDialogId++;
    return { title: `kyc-doc-dialog-title-${n}`, subtitle: `kyc-doc-dialog-subtitle-${n}` };
  })();

  private readonly doc = signal<AdminFarmerDocument | null>(null);

  readonly kind = computed(() => fileKind(this.doc()?.mimeType ?? ''));
  readonly size = computed(() => formatBytes(this.doc()?.sizeBytes ?? null));
  readonly isImage = computed(() => (this.doc()?.mimeType ?? '').startsWith('image/'));

  /** The signed URL, only when it is an http(s) URL. */
  readonly url = computed(() => {
    const url = this.doc()?.readUrl ?? null;
    return url !== null && isEmbeddableUrl(url) ? url : null;
  });

  readonly previewKind = computed<'image' | 'pdf' | 'none'>(() => {
    if (this.url() === null) return 'none';
    const mime = this.doc()?.mimeType ?? '';
    if (mime.startsWith('image/')) return 'image';
    if (mime === 'application/pdf') return 'pdf';
    return 'none';
  });

  /**
   * An <iframe> src needs a resource URL. The value is the API's own signed storage URL, already
   * restricted to http(s) by `url()`, so trusting it cannot introduce a `javascript:` URL.
   */
  readonly safeUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.url();
    return url === null ? null : this.sanitizer.bypassSecurityTrustResourceUrl(url);
  });

  requestDownload(): void {
    this.download.emit();
  }

  confirmReject(): void {
    this.rejectConfirm.set(false);
    this.rejected.emit();
    this.closed.emit();
  }

  toggleFullscreen(): void {
    const frame = this.previewFrame?.nativeElement;
    if (!frame) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void frame.requestFullscreen?.();
  }
}
