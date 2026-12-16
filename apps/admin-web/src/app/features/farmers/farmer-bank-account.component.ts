/**
 * Farmers Management -> Farmer Details -> Payout -> Bank Account Details.
 *
 * INTENTIONALLY STATIC (demo data, no API): the destination comes from FarmerKycService (answers
 * from farmers.static-data.ts via `of()`), the name/code from FarmersService, and the extra facts
 * (branch type, verified on/by, passbook, last payout) from `staticBankDetailsFor`. No HTTP
 * client, no network. The reveal toggle shows a clearly fake full number: the real API only carries the
 * last 4 digits (BR-53a), so a production version has nothing to reveal.
 *
 * Verified/Active pills follow the destination's `isVerified` flag; the Primary pill follows
 * `isDefault`. Money stays a decimal string end to end and is formatted through the shared helper.
 */
import { CommonModule, formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, LOCALE_ID, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { format as formatMoney, parseMoney, type Money } from '@tohfa/shared-types';
import { forkJoin } from 'rxjs';
import { FarmerKycDocumentDialogComponent } from './farmer-kyc-document-dialog.component';
import { FarmerKycService, fileKind, formatBytes } from './farmer-kyc-tab.service';
import { FARMER_BANK_STRINGS as S } from './farmer-bank-account.strings';
import { FarmersService, type AdminFarmerDetail, type AdminFarmerDocument } from './farmers.service';
import { staticBankDetailsFor, type StaticBankDetails } from './farmers.static-data';

/** Whole rupees where there are no paise ("Rs 7,200"), exact paise otherwise; string work only. */
function rupees(m: Money): string {
  const text = formatMoney(m);
  return text.endsWith('.00') ? text.slice(0, -3) : text;
}

interface BankView {
  farmer: AdminFarmerDetail;
  bank: StaticBankDetails;
}

@Component({
  selector: 'tohfa-farmer-bank-account',
  standalone: true,
  imports: [CommonModule, FarmerKycDocumentDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .tile {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-11) * 5);
        height: calc(var(--space-11) * 5);
        border-radius: var(--r-md);
      }
      .tile .icon {
        font-size: var(--icon-dialog-close);
      }
      .tile-amber {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .tile-rose {
        background: var(--err-bg);
        color: var(--err);
      }

      /* ---------- Page header ---------- */
      .page-head {
        display: flex;
        align-items: center;
        gap: var(--space-14);
        margin-bottom: var(--space-20);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title-login);
        font-weight: var(--fw-xbold);
      }
      .page-sub {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* ---------- Summary ---------- */
      .summary {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-14);
        margin-bottom: var(--space-20);
      }
      .bank-name {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-bold);
      }
      .pill {
        gap: var(--space-4);
      }
      .pill .icon {
        font-size: var(--fs-cell);
      }

      /* ---------- Two-column layout ---------- */
      .cols {
        display: grid;
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
        gap: var(--space-20);
        align-items: start;
        margin-bottom: var(--space-24);
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: var(--space-20);
      }
      .panel {
        padding: 0;
        overflow: hidden;
      }
      .panel-head {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        padding: var(--space-14) var(--space-18);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
      }
      .panel-head .icon {
        font-size: var(--icon-nav);
      }
      .panel-head.usage {
        color: var(--err);
      }
      .panel-body {
        padding: var(--space-16) var(--space-18);
      }

      /* ---------- Detail rows ---------- */
      .rows {
        margin: 0;
        padding: 0 var(--space-18);
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-16);
        padding: var(--space-14) 0;
        border-bottom: 1px solid var(--tohfa-divider);
      }
      .row:last-child {
        border-bottom: 0;
      }
      .row dt {
        display: flex;
        align-items: center;
        gap: var(--space-10);
        font-size: var(--fs-cell);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .row dt .icon {
        color: var(--tohfa-muted);
      }
      .row dd {
        display: flex;
        align-items: center;
        gap: var(--space-8);
        margin: 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        text-align: right;
        overflow-wrap: anywhere;
      }
      .muted {
        color: var(--tohfa-muted);
      }
      .eye {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--tohfa-min-touch-target);
        min-height: var(--tohfa-min-touch-target);
        border: 0;
        border-radius: var(--r-md);
        background: transparent;
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .eye:focus-visible {
        outline: 2px solid var(--tohfa-primary);
      }

      /* ---------- Document ---------- */
      .file {
        display: flex;
        align-items: center;
        gap: var(--space-14);
        margin-bottom: var(--space-16);
        padding: var(--space-14);
        border: 1px solid var(--tohfa-amber-border);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
      }
      .file-icon {
        background: var(--err-bg);
        color: var(--err);
      }
      .file-name {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        overflow-wrap: anywhere;
      }
      .file-meta {
        margin-top: var(--space-4);
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .btn-block {
        display: flex;
        width: 100%;
        min-height: var(--tohfa-min-touch-target);
        margin-top: var(--space-10);
      }
      .btn-block:first-of-type {
        margin-top: 0;
      }
      .btn-block[aria-disabled='true'] {
        cursor: not-allowed;
        opacity: 0.7;
      }
      .notice {
        margin: var(--space-10) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }

      /* ---------- Usage ---------- */
      .usage-box {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-14);
        border: 1px solid var(--ok-bd);
        border-radius: var(--r-md);
        background: var(--ok-bg);
      }
      .usage-box.off {
        border-color: var(--tohfa-border);
        background: var(--tohfa-page);
      }
      .usage-box > .icon {
        font-size: var(--icon-dialog-close);
        color: var(--ok);
      }
      .usage-box.off > .icon {
        color: var(--tohfa-muted);
      }
      .usage-main {
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
      }
      .usage-sub {
        margin-top: var(--space-4);
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }

      .empty {
        margin: 0 0 var(--space-20);
        padding: var(--space-32);
        text-align: center;
        color: var(--tohfa-slate);
      }
      .back {
        gap: var(--space-8);
        min-height: var(--tohfa-min-touch-target);
      }

      @media (max-width: 1100px) {
        .cols {
          grid-template-columns: minmax(0, 1fr);
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="tile tile-amber" aria-hidden="true"><span class="material-symbols-outlined icon">account_balance</span></span>
      <div>
        <h1 class="page-title">{{ S.TITLE }}</h1>
        <p class="page-sub">{{ S.SUBTITLE }}</p>
      </div>
    </header>

    <p *ngIf="state() === 'loading'" class="tohfa-banner tohfa-banner-info" role="status">{{ S.LOADING }}</p>
    <p *ngIf="state() === 'missing'" class="tohfa-banner tohfa-banner-danger" role="alert">{{ S.NOT_FOUND }}</p>
    <p *ngIf="state() === 'empty'" class="tohfa-card empty" role="status">{{ S.EMPTY }}</p>

    <ng-container *ngIf="view() as v">
      <section class="tohfa-card summary" [attr.aria-label]="S.TITLE">
        <span class="tile tile-rose" aria-hidden="true"><span class="material-symbols-outlined icon">account_balance</span></span>
        <h2 class="bank-name">{{ v.bank.destination.bankName }}</h2>
        <span class="tohfa-badge pill" [ngClass]="v.bank.destination.isVerified ? 'tohfa-badge-success' : 'tohfa-badge-warning'">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ v.bank.destination.isVerified ? 'check_circle' : 'schedule' }}</span>
          {{ v.bank.destination.isVerified ? S.BANK_VERIFIED : S.BANK_NOT_VERIFIED }}
        </span>
        <span *ngIf="v.bank.destination.isDefault" class="tohfa-badge tohfa-badge-warning pill">
          <span class="material-symbols-outlined icon" aria-hidden="true">star</span>{{ S.PRIMARY }}
        </span>
      </section>

      <div class="cols">
        <section class="tohfa-card panel" aria-labelledby="bank-details-title">
          <h2 class="panel-head" id="bank-details-title">
            <span class="material-symbols-outlined icon" aria-hidden="true">account_balance</span>{{ S.DETAILS_TITLE }}
          </h2>
          <dl class="rows">
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">person</span>{{ S.HOLDER }}</dt>
              <dd>{{ v.bank.destination.accountHolderName }}</dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">badge</span>{{ S.FARMER_ID }}</dt>
              <dd>{{ v.farmer.tohfaFarmerId }}</dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">pin</span>{{ S.ACCOUNT_NUMBER }}</dt>
              <dd>
                <span>{{ accountNumber(v) }}</span>
                <button
                  type="button"
                  class="eye"
                  [attr.aria-pressed]="revealed()"
                  [attr.aria-label]="revealed() ? S.HIDE_LABEL : S.REVEAL_LABEL"
                  [title]="revealed() ? S.HIDE_LABEL : S.REVEAL_LABEL"
                  (click)="revealed.set(!revealed())"
                >
                  <span class="material-symbols-outlined icon" aria-hidden="true">{{ revealed() ? 'visibility_off' : 'visibility' }}</span>
                </button>
              </dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">tag</span>{{ S.IFSC }}</dt>
              <dd>{{ v.bank.destination.ifsc }}</dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">location_on</span>{{ S.BRANCH }}</dt>
              <dd>{{ v.bank.destination.branchName }}</dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">savings</span>{{ S.ACCOUNT_TYPE }}</dt>
              <dd>{{ S.TYPE[v.bank.accountType] }}</dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">toggle_on</span>{{ S.ACCOUNT_STATUS }}</dt>
              <dd>
                <span class="tohfa-badge tohfa-badge-sm pill" [ngClass]="v.bank.status === 'ACTIVE' ? 'tohfa-badge-success' : 'tohfa-badge-neutral'">
                  {{ S.STATUS[v.bank.status] }}
                </span>
              </dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">verified_user</span>{{ S.VERIFICATION_STATUS }}</dt>
              <dd>
                <span class="tohfa-badge tohfa-badge-sm pill" [ngClass]="v.bank.destination.isVerified ? 'tohfa-badge-success' : 'tohfa-badge-warning'">
                  <span *ngIf="v.bank.destination.isVerified" class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>
                  {{ v.bank.destination.isVerified ? S.VERIFIED : S.NOT_VERIFIED }}
                </span>
              </dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">calendar_month</span>{{ S.VERIFIED_ON }}</dt>
              <dd [class.muted]="!v.bank.verifiedOn">{{ v.bank.verifiedOn ? date(v.bank.verifiedOn) : S.DASH }}</dd>
            </div>
            <div class="row">
              <dt><span class="material-symbols-outlined icon" aria-hidden="true">admin_panel_settings</span>{{ S.VERIFIED_BY }}</dt>
              <dd [class.muted]="!v.bank.verifiedBy">{{ v.bank.verifiedBy ?? S.DASH }}</dd>
            </div>
          </dl>
        </section>

        <div class="stack">
          <section class="tohfa-card panel" aria-labelledby="bank-doc-title">
            <h2 class="panel-head" id="bank-doc-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">description</span>{{ S.DOCUMENT_TITLE }}
            </h2>
            <div class="panel-body">
              <div class="file">
                <span class="tile file-icon" aria-hidden="true"><span class="material-symbols-outlined icon">picture_as_pdf</span></span>
                <div>
                  <div class="file-name">{{ v.bank.passbook.name }}</div>
                  <div class="file-meta">{{ fileMeta(v) }}</div>
                </div>
              </div>
              <button type="button" class="tohfa-btn tohfa-btn-outline-amber btn-block" (click)="dialogOpen.set(true)">
                <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>{{ S.DOCUMENT_VIEW }}
              </button>
              <button
                type="button"
                class="tohfa-btn tohfa-btn-secondary btn-block"
                (click)="downloadProof(v)"
              >
                <span class="material-symbols-outlined icon" aria-hidden="true">download</span>{{ S.DOCUMENT_DOWNLOAD }}
              </button>
              <p class="notice" role="status" aria-live="polite">{{ notice() }}</p>
            </div>
          </section>

          <section class="tohfa-card panel" aria-labelledby="bank-usage-title">
            <h2 class="panel-head usage" id="bank-usage-title">
              <span class="material-symbols-outlined icon" aria-hidden="true">payments</span>{{ S.USAGE_TITLE }}
            </h2>
            <div class="panel-body">
              <div class="usage-box" [class.off]="!v.bank.destination.isVerified">
                <span class="material-symbols-outlined icon" aria-hidden="true">{{ v.bank.destination.isVerified ? 'check_circle' : 'schedule' }}</span>
                <div>
                  <div class="usage-main">{{ v.bank.destination.isVerified ? S.USAGE_USED : S.USAGE_NOT_USED }}</div>
                  <div class="usage-sub">{{ lastPayoutText(v) }}</div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>

      <tohfa-farmer-kyc-document-dialog
        *ngIf="dialogOpen()"
        [document]="passbookDocument(v)"
        [title]="S.DOCUMENT_TITLE"
        [subtitle]="S.DOCUMENT_DIALOG_SUBTITLE"
        icon="account_balance"
        [statusLabel]="v.bank.destination.isVerified ? S.VERIFIED : S.NOT_VERIFIED"
        [statusTone]="v.bank.destination.isVerified ? 'success' : 'warning'"
        [fileLabel]="v.bank.passbook.name"
        [downloadHint]="S.DOCUMENT_DOWNLOAD_HINT"
        (closed)="dialogOpen.set(false)"
      ></tohfa-farmer-kyc-document-dialog>
    </ng-container>

    <button *ngIf="state() !== 'loading'" type="button" class="tohfa-btn tohfa-btn-outline-amber back" (click)="back()">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK }}
    </button>
  `,
})
export class FarmerBankAccountComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly farmers = inject(FarmersService);
  private readonly kyc = inject(FarmerKycService);
  private readonly locale = inject(LOCALE_ID);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly state = signal<'loading' | 'ready' | 'empty' | 'missing'>('loading');
  readonly view = signal<BankView | null>(null);
  readonly revealed = signal(false);
  readonly dialogOpen = signal(false);
  readonly notice = signal('');

  private farmerId = '';

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.farmerId = params.get('id') ?? '';
      this.load();
    });
  }

  private load(): void {
    this.state.set('loading');
    this.view.set(null);
    this.revealed.set(false);
    this.dialogOpen.set(false);
    this.notice.set('');
    forkJoin({ farmer: this.farmers.get(this.farmerId), dests: this.kyc.payoutDestinations(this.farmerId) }).subscribe({
      next: ({ farmer, dests }) => {
        // Same preference as the Payout tab card: default BANK, then any BANK.
        const dest = dests.items.find((d) => d.kind === 'BANK' && d.isDefault) ?? dests.items.find((d) => d.kind === 'BANK');
        const bank = dest ? staticBankDetailsFor(this.farmerId) : null;
        if (!dest || !bank) {
          this.state.set('empty');
          return;
        }
        this.view.set({ farmer, bank: { ...bank, destination: dest } });
        this.state.set('ready');
      },
      error: () => this.state.set('missing'),
    });
  }

  accountNumber(v: BankView): string {
    // Demo-only reveal; see the file header. The masked form is what the real API supports.
    return this.revealed() ? v.bank.fullAccountNumber.replace(/(.{4})(?=.)/g, '$1 ') : S.masked(v.bank.destination.accountNumberLast4 ?? '');
  }

  date(iso: string): string {
    return formatDate(iso, 'dd MMM y', this.locale, 'UTC');
  }

  fileMeta(v: BankView): string {
    return S.fileMeta(fileKind(v.bank.passbook.mimeType), formatBytes(v.bank.passbook.sizeBytes));
  }

  lastPayoutText(v: BankView): string {
    const p = v.bank.lastPayout;
    return p ? S.lastPayout(p.id, rupees(parseMoney(p.amount)), this.date(p.date)) : S.USAGE_NO_PAYOUT;
  }

  /**
   * The dialog previews only http(s) URLs (isEmbeddableUrl, deliberately not loosened), so with no
   * readUrl it shows its own "no file / cannot preview" state for this static placeholder.
   */
  passbookDocument(v: BankView): AdminFarmerDocument {
    return {
      id: `doc-${v.farmer.id}-bank-proof`,
      docType: 'BANK_PROOF',
      mimeType: v.bank.passbook.mimeType,
      sizeBytes: v.bank.passbook.sizeBytes,
      isMandatory: false,
      verificationStatus: v.bank.destination.isVerified ? 'VERIFIED' : 'UNVERIFIED',
      verifiedBy: v.bank.verifiedBy,
      verifiedAt: v.bank.verifiedOn,
      rejectReason: null,
      uploadedAt: v.farmer.createdAt,
      readUrl: null,
    };
  }

  downloadProof(v: BankView): void {
    const content = [
      `Farmer: ${v.farmer.fullName} (${v.farmer.tohfaFarmerId})`,
      `Bank: ${v.bank.destination.bankName}`,
      `Account Holder: ${v.bank.destination.accountHolderName}`,
      `Account Number: ${this.accountNumber(v)}`,
      `IFSC: ${v.bank.destination.ifsc}`,
      `Branch: ${v.bank.destination.branchName}`,
      `File: ${v.bank.passbook.name}`,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = v.bank.passbook.name.replace(/\.pdf$/i, '.txt');
    a.click();
    URL.revokeObjectURL(url);
    this.notice.set(`Downloaded ${v.bank.passbook.name}`);
  }

  back(): void {
    void this.router.navigate(['/farmers', this.farmerId], { queryParams: { tab: 'payout' } });
  }
}
