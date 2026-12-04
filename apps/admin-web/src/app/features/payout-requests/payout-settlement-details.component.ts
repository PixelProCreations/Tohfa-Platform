/**
 * SA-M11-S11a Payout Settlement Details — Settled (designs 50 bottom, 53, 54 top): the approvals-side
 * read-only view of a settled payout. "Back to Approvals Inbox" returns to /approvals; Print uses the
 * browser; "Download Settlement Receipt" opens the receipt modal (design 38); a document's View opens
 * the Bank Transfer Confirmation viewer (designs 54–55).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { DocumentViewerDialogComponent } from './document-viewer-dialog.component';
import { PaymentReceiptDialogComponent } from './payment-receipt-dialog.component';
import { downloadDocument } from './payout-document-content';
import { PayoutDocumentsComponent } from './payout-documents.component';
import { PayoutHeaderStripComponent, type StripFact } from './payout-header-strip.component';
import { injectPayoutPage } from './payout-page';
import { formatRupees, maskAccount, sumPaise } from './payout-requests.logic';
import type { MockDocument } from './payout-requests.mock';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';
import { PayoutTimelineComponent, type TimelineItem } from './payout-timeline.component';

@Component({
  selector: 'tohfa-payout-settlement-details',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    DocumentViewerDialogComponent,
    PaymentReceiptDialogComponent,
    PayoutDocumentsComponent,
    PayoutHeaderStripComponent,
    PayoutStageNoticeComponent,
    PayoutTimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_SHARED_STYLES,
    `
      .settled-banner { justify-content: space-between; flex-wrap: wrap; }
      .banner-facts { display: flex; gap: var(--space-24); }
      .banner-facts span { display: flex; gap: var(--space-6); align-items: flex-start; color: var(--tohfa-slate); font-size: var(--fs-badge-s); font-weight: var(--fw-medium); }
      .banner-facts strong { display: block; color: var(--tohfa-ink); font-size: var(--fs-badge); }
      .main { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: var(--space-16); align-items: start; }
      .two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-16); align-items: start; }
      .timeline-card { grid-row: span 2; }
      table { width: 100%; border-collapse: collapse; font-size: var(--fs-badge); }
      th { text-align: left; padding: var(--space-8) var(--space-12); background: var(--tohfa-amber-tint); }
      th:last-child, td:last-child { text-align: right; }
      td { padding: var(--space-10) var(--space-12); border-bottom: var(--border-divider); }
      tfoot td { background: var(--tohfa-amber-tint); font-weight: var(--fw-xbold); border-bottom: none; }
      .tbl-wrap { padding: var(--space-12); }
      .end { display: flex; gap: var(--space-10); }
      @media (max-width: 1100px) { .main, .two { grid-template-columns: minmax(0, 1fr); } }
      @media print { .actions { display: none; } }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <tohfa-payout-header-strip [heading]="S.PAYOUT_ID_HEAD" [subheading]="v.payout.requestId" [facts]="facts()" />

      <tohfa-payout-stage-notice [id]="page.id()" stage="settlement-details" [status]="v.state.status" />

      <div class="tohfa-banner tohfa-banner-success banner settled-banner" role="status">
        <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>
        <div>
          <strong>{{ S.SETTLED_SUCCESS_TITLE }}</strong>
          <p>{{ S.settledSuccessText(amount()) }}</p>
        </div>
        <div class="banner-facts">
          <span>
            <span class="material-symbols-outlined icon-s" aria-hidden="true">calendar_month</span>
            <span>{{ S.SETTLED_ON }}<strong>{{ v.payout.times.settled }}</strong></span>
          </span>
          <span>
            <span class="material-symbols-outlined icon-s" aria-hidden="true">receipt</span>
            <span>{{ S.SETTLEMENT_REF_NO }}<strong>{{ settlementRef() }}</strong></span>
          </span>
        </div>
      </div>

      <div class="main">
        <div class="col">
          <div class="two">
            <section class="tohfa-card panel">
              <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">person</span>{{ S.REQUEST_INFORMATION }}</h2>
              <dl class="rows">
                <div class="row"><dt>{{ S.FARMER }}</dt><dd>{{ v.payout.farmer.name }}</dd></div>
                <div class="row"><dt>{{ S.FARMER_ID }}</dt><dd>{{ v.payout.farmer.id }}</dd></div>
                <div class="row"><dt>{{ S.REQUESTED_BY_TITLE }}</dt><dd>{{ v.payout.requestedBy }}</dd></div>
                <div class="row"><dt>{{ S.SUBMITTED_ON }}</dt><dd>{{ v.payout.submittedOn }}</dd></div>
                <div class="row"><dt>{{ S.PAYOUT_PURPOSE }}</dt><dd>{{ v.payout.purpose }}</dd></div>
                <div class="row"><dt>{{ S.REQUESTED_AMOUNT }}</dt><dd class="money-purple">{{ amount() }}</dd></div>
              </dl>
            </section>
            <section class="tohfa-card panel">
              <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">receipt_long</span>{{ S.SETTLEMENT_DETAILS }}</h2>
              <dl class="rows">
                <div class="row">
                  <dt>{{ S.SETTLEMENT_STATUS }}</dt>
                  <dd class="t-ok"><span class="material-symbols-outlined icon-s" aria-hidden="true">check_circle</span>{{ S.STATUS.SETTLED }}</dd>
                </div>
                <div class="row"><dt>{{ S.SETTLEMENT_DATE }}</dt><dd>{{ v.payout.times.settled }}</dd></div>
                <div class="row"><dt>{{ S.PAID_AMOUNT }}</dt><dd>{{ amount() }}</dd></div>
                <div class="row"><dt>{{ S.PAYMENT_METHOD }}</dt><dd>{{ S.METHOD[v.state.method] }}</dd></div>
                <div class="row"><dt>{{ S.SETTLEMENT_REFERENCE }}</dt><dd>{{ settlementRef() }}</dd></div>
                <div class="row">
                  <dt>{{ S.RECONCILIATION_STATUS }}</dt>
                  <dd class="t-ok"><span class="material-symbols-outlined icon-s" aria-hidden="true">task_alt</span>{{ S.RECONCILED }}</dd>
                </div>
              </dl>
            </section>
            <section class="tohfa-card panel">
              <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">layers</span>{{ S.PAYOUT_BREAKDOWN }}</h2>
              <div class="tbl-wrap">
                <table>
                  <thead><tr><th class="tohfa-table-header">{{ S.DESCRIPTION_COL }}</th><th class="tohfa-table-header">{{ S.AMOUNT_COL }}</th></tr></thead>
                  <tbody><tr *ngFor="let b of v.payout.breakdown"><td>{{ b.label }}</td><td>{{ fmt(b.amountPaise) }}</td></tr></tbody>
                  <tfoot><tr><td>{{ S.TOTAL_SETTLEMENT_AMOUNT }}</td><td>{{ total() }}</td></tr></tfoot>
                </table>
              </div>
            </section>
            <section class="tohfa-card panel">
              <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">account_balance</span>{{ S.BANK_TRANSACTION_DETAILS }}</h2>
              <dl class="rows">
                <div class="row"><dt>{{ S.BANK_NAME }}</dt><dd>{{ v.payout.bankTransaction.bankName }}</dd></div>
                <div class="row"><dt>{{ S.ACCOUNT_NUMBER }}</dt><dd>{{ account() }}</dd></div>
                <div class="row"><dt>{{ S.IFSC_CODE }}</dt><dd>{{ v.payout.bankTransaction.ifsc }}</dd></div>
                <div class="row"><dt>{{ S.TRANSACTION_ID_UTR }}</dt><dd>{{ v.state.paid?.reference ?? v.payout.bankTransaction.utr }}</dd></div>
                <div class="row"><dt>{{ S.TRANSACTION_DATE_TIME }}</dt><dd>{{ v.payout.bankTransaction.at }}</dd></div>
                <div class="row">
                  <dt>{{ S.BANK_CONFIRMATION }}</dt>
                  <dd class="t-ok"><span class="material-symbols-outlined icon-s" aria-hidden="true">check_circle</span>{{ S.RECEIVED }}</dd>
                </div>
              </dl>
            </section>
            <section class="tohfa-card panel">
              <h2 class="panel-head plain">
                <span class="material-symbols-outlined icon-s" aria-hidden="true">description</span>{{ S.documentsCount(S.SETTLEMENT_DOCUMENTS, v.payout.settlementDocuments.length) }}
              </h2>
              <div class="panel-body">
                <tohfa-payout-documents [documents]="v.payout.settlementDocuments" [outlined]="true" (view)="viewing.set($event)" (download)="download($event)" />
              </div>
            </section>
            <section class="tohfa-card panel">
              <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">verified_user</span>{{ S.AUDIT_INFORMATION }}</h2>
              <dl class="rows">
                <div class="row"><dt>{{ S.CREATED_ON }}</dt><dd>{{ v.payout.audit.createdOn }}</dd></div>
                <div class="row"><dt>{{ S.LAST_UPDATED_ON }}</dt><dd>{{ v.payout.times.settled }}</dd></div>
                <div class="row"><dt>{{ S.LAST_UPDATED_BY }}</dt><dd>{{ v.payout.audit.updatedBy }}</dd></div>
                <div class="row"><dt>{{ S.SOURCE_MODULE }}</dt><dd>{{ v.payout.audit.sourceModule }}</dd></div>
              </dl>
            </section>
          </div>
        </div>

        <section class="tohfa-card panel timeline-card">
          <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">schedule</span>{{ S.SETTLEMENT_TIMELINE }}</h2>
          <div class="panel-body"><tohfa-payout-timeline [items]="timeline()" /></div>
        </section>
      </div>

      <div class="actions split">
        <a class="tohfa-btn tohfa-btn-secondary" routerLink="/approvals">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">chevron_left</span>{{ S.BACK_TO_APPROVALS }}
        </a>
        <div class="end">
          <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="print()">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">print</span>{{ S.PRINT }}
          </button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="receiptOpen.set(true)">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">download</span>{{ S.DOWNLOAD_SETTLEMENT_RECEIPT }}
          </button>
        </div>
      </div>

      <tohfa-document-viewer-dialog *ngIf="viewing() as d" [document]="d" [view]="v" (closed)="viewing.set(null)" />
      <tohfa-payment-receipt-dialog *ngIf="receiptOpen()" [view]="v" (closed)="receiptOpen.set(false)" />
    </ng-container>
  `,
})
export class PayoutSettlementDetailsComponent {
  protected readonly S = S;
  protected readonly page = injectPayoutPage('settlement-details');
  protected readonly viewing = signal<MockDocument | null>(null);
  protected readonly receiptOpen = signal(false);

  protected readonly amount = computed(() => formatRupees(this.page.view()?.payout.produceAmountPaise ?? 0));
  protected readonly total = computed(() => formatRupees(sumPaise((this.page.view()?.payout.breakdown ?? []).map((b) => b.amountPaise))));
  protected readonly account = computed(() => maskAccount(this.page.view()?.payout.bankTransaction.accountLast4 ?? '', 'dots'));
  protected readonly settlementRef = computed(() => {
    const v = this.page.view();
    return v?.state.settlement?.utr ?? v?.payout.settlementReference ?? '';
  });

  protected readonly facts = computed<StripFact[]>(() => {
    const v = this.page.view();
    if (!v) return [];
    return [
      { label: S.STATUS_HEAD, value: S.STATUS.SETTLED, tone: 'ok', icon: 'check_circle' },
      { label: S.SETTLEMENT_AMOUNT, value: this.amount() },
      { label: S.FARMER, value: v.payout.farmer.name },
      { label: S.FARMER_ID, value: v.payout.farmer.id },
      { label: S.ZONE, value: v.payout.farmer.zone },
    ];
  });

  protected readonly timeline = computed<TimelineItem[]>(() =>
    (this.page.view()?.payout.settlementTimeline ?? []).map((e) => ({
      title: e.title,
      text: e.text,
      at: e.at,
      badge: e.badge,
      tone: e.tone,
      state: 'done' as const,
    })),
  );

  protected fmt(paise: number): string {
    return formatRupees(paise);
  }

  protected download(doc: MockDocument): void {
    const v = this.page.view();
    if (v) downloadDocument(doc, v);
  }

  protected print(): void {
    window.print();
  }
}
