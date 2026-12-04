/**
 * SA-M11-S14 Payout Settlement — Completed (designs 51, 52). Print uses the browser; "Download
 * Settlement Receipt" opens the Payment Receipt modal (design 38); a document's View opens the
 * Bank Transfer Confirmation viewer (designs 54–55); "View Details" opens the S11a settled view.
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
import { PayoutProgressComponent, type ProgressStep } from './payout-progress.component';
import { formatRupees, maskAccount, stagePath } from './payout-requests.logic';
import type { MockDocument } from './payout-requests.mock';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';
import { PayoutTimelineComponent, type TimelineItem } from './payout-timeline.component';

@Component({
  selector: 'tohfa-payout-settled',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    DocumentViewerDialogComponent,
    PaymentReceiptDialogComponent,
    PayoutDocumentsComponent,
    PayoutHeaderStripComponent,
    PayoutProgressComponent,
    PayoutStageNoticeComponent,
    PayoutTimelineComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_SHARED_STYLES,
    `
      .top { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); gap: var(--space-16); align-items: stretch; }
      .settled-note { align-items: flex-start; }
      .settled-note strong { display: block; }
      .grid-2 { grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); }
      .summary-box { margin: var(--space-12) var(--space-16) 0; }
      .summary-box strong { display: block; }
      .done-list { list-style: none; margin: 0; padding: var(--space-12) var(--space-16) var(--space-16); display: flex; flex-direction: column; gap: var(--space-10); }
      .done-list li { display: flex; gap: var(--space-8); align-items: center; font-size: var(--fs-badge); }
      .done-list .material-symbols-outlined { color: var(--ok); font-size: var(--icon-btn); }
      .remarks-box { padding: var(--space-12); border: 1px solid var(--tohfa-border); border-radius: var(--r-sm); font-size: var(--fs-badge); margin: 0; }
      .end { display: flex; gap: var(--space-10); flex-wrap: wrap; }
      @media (max-width: 1100px) { .top { grid-template-columns: minmax(0, 1fr); } }
      @media print { .actions { display: none; } }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <tohfa-payout-header-strip [heading]="S.FARMER_PAYOUT" [subheading]="S.requestIdLine(v.payout.requestId)" [facts]="facts()" />

      <tohfa-payout-stage-notice [id]="page.id()" stage="settled" [status]="v.state.status" />

      <div class="top">
        <section class="tohfa-card panel">
          <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">share</span>{{ S.PAYMENT_PROGRESS }}</h2>
          <tohfa-payout-progress [steps]="progress()" />
        </section>
        <div class="note ok settled-note" role="status">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">check_circle</span>
          <span><strong>{{ S.PAYOUT_SETTLED }}</strong><p>{{ S.payoutSettledText(amount()) }}</p></span>
        </div>
      </div>

      <div class="grid-2">
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">credit_card</span>{{ S.PAYMENT_SETTLEMENT_DETAILS }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.PAYMENT_METHOD }}</dt><dd>{{ S.METHOD[v.state.method] }}</dd></div>
              <div class="row"><dt>{{ S.BANK_ACCOUNT_FARMER }}</dt><dd>{{ bankLine() }}</dd></div>
              <div class="row"><dt>{{ S.PAYMENT_REFERENCE_UTR }}</dt><dd>{{ v.state.paid?.reference ?? v.payout.bankTransaction.utr }}</dd></div>
              <div class="row"><dt>{{ S.PAYMENT_DATE }}</dt><dd>{{ v.payout.times.paid }}</dd></div>
              <div class="row"><dt>{{ S.SETTLEMENT_DATE }}</dt><dd>{{ v.payout.times.settled }}</dd></div>
              <div class="row"><dt>{{ S.PAID_AMOUNT }}</dt><dd class="money-amber">{{ amount() }}</dd></div>
              <div class="row">
                <dt>{{ S.SETTLEMENT_STATUS }}</dt>
                <dd class="t-ok"><span class="material-symbols-outlined icon-s" aria-hidden="true">check_circle</span>{{ S.STATUS.SETTLED }}</dd>
              </div>
              <div class="row"><dt>{{ S.SETTLEMENT_REFERENCE }}</dt><dd>{{ settlementRef() }}</dd></div>
            </dl>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">description</span>{{ S.documentsCount(S.SETTLEMENT_DOCUMENTS, v.payout.settlementDocuments.length) }}
            </h2>
            <div class="panel-body">
              <tohfa-payout-documents [documents]="v.payout.settlementDocuments" (view)="viewing.set($event)" (download)="download($event)" />
            </div>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">chat</span>{{ S.SETTLEMENT_REMARKS }}</h2>
            <div class="panel-body"><p class="remarks-box">{{ remarks() }}</p></div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">verified</span>{{ S.SETTLEMENT_SUMMARY }}</h2>
            <div class="note ok summary-box">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">check_circle</span>
              <span><strong>{{ S.SETTLEMENT_COMPLETED }}</strong><p>{{ S.SETTLEMENT_COMPLETED_TEXT }}</p></span>
            </div>
            <ul class="done-list">
              <li *ngFor="let c of doneChecks()">
                <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>{{ c }}
              </li>
            </ul>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">history</span>{{ S.TRANSACTION_TIMELINE }}</h2>
            <div class="panel-body"><tohfa-payout-timeline [items]="timeline()" /></div>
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

      <div class="actions split">
        <a class="tohfa-btn tohfa-btn-secondary" [routerLink]="stagePath(page.id(), 'details')">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">chevron_left</span>{{ S.BACK_TO_REQUEST_DETAILS }}
        </a>
        <div class="end">
          <button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="print()">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">print</span>{{ S.PRINT }}
          </button>
          <button type="button" class="tohfa-btn tohfa-btn-outline-amber" (click)="receiptOpen.set(true)">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">download</span>{{ S.DOWNLOAD_SETTLEMENT_RECEIPT }}
          </button>
          <a class="tohfa-btn tohfa-btn-primary" [routerLink]="stagePath(page.id(), 'settlement-details')">{{ S.VIEW_DETAILS }}</a>
        </div>
      </div>

      <tohfa-document-viewer-dialog *ngIf="viewing() as d" [document]="d" [view]="v" (closed)="viewing.set(null)" />
      <tohfa-payment-receipt-dialog *ngIf="receiptOpen()" [view]="v" (closed)="receiptOpen.set(false)" />
    </ng-container>
  `,
})
export class PayoutSettledComponent {
  protected readonly S = S;
  protected readonly stagePath = stagePath;
  protected readonly page = injectPayoutPage('settled');
  protected readonly viewing = signal<MockDocument | null>(null);
  protected readonly receiptOpen = signal(false);

  protected readonly amount = computed(() => formatRupees(this.page.view()?.payout.produceAmountPaise ?? 0));
  protected readonly settlementRef = computed(() => {
    const v = this.page.view();
    return v?.state.settlement?.utr ?? v?.payout.settlementReference ?? '';
  });
  protected readonly remarks = computed(() => this.page.view()?.state.settlement?.remarks ?? S.defaultSettlementRemarks(this.amount()));
  protected readonly bankLine = computed(() => {
    const a = this.page.view()?.payout.payoutAccount;
    return a ? S.accountIfsc(maskAccount(a.accountLast4, 'stars'), a.ifsc) : '';
  });
  protected readonly doneChecks = computed(() => [S.CHECK_UTR, S.checkAmount(this.amount()), S.CHECK_BANK, S.CHECK_PROOF, S.CHECK_RECORDED]);

  protected readonly facts = computed<StripFact[]>(() => {
    const v = this.page.view();
    if (!v) return [];
    return [
      { label: S.STATUS_HEAD, value: S.STATUS.SETTLED, tone: 'ok', icon: 'check_circle' },
      { label: S.AMOUNT_HEAD, value: this.amount() },
      { label: S.FARMER, value: v.payout.farmer.name },
      { label: S.FARMER_ID, value: v.payout.farmer.id },
      { label: S.ZONE, value: v.payout.farmer.zone },
    ];
  });

  protected readonly progress = computed<ProgressStep[]>(() => {
    const t = this.page.view()?.payout.times;
    return [
      { label: S.STEP_APPROVED, sub: [t?.approved ?? ''], state: 'done' },
      { label: S.STEP_IN_PROCESSING, sub: [t?.processing ?? ''], state: 'done' },
      { label: S.STEP_PAID, sub: [t?.paid ?? ''], state: 'done' },
      { label: S.STEP_SETTLED, sub: [t?.settled ?? ''], state: 'done' },
    ];
  });

  protected readonly timeline = computed<TimelineItem[]>(() => {
    const t = this.page.view()?.payout.times;
    return [
      { title: S.STEP_APPROVED, text: S.TL_APPROVED_TEXT, at: t?.approved ?? '', state: 'done' },
      { title: S.STEP_IN_PROCESSING, text: S.TL_PROCESSING_TEXT, at: t?.processing ?? '', state: 'done' },
      { title: S.STEP_PAID, text: S.TL_PAID_TEXT, at: t?.paid ?? '', state: 'done' },
      { title: S.STEP_SETTLED, text: S.TL_SETTLED_TEXT, at: t?.settled ?? '', state: 'done' },
    ];
  });

  protected download(doc: MockDocument): void {
    const v = this.page.view();
    if (v) downloadDocument(doc, v);
  }

  protected print(): void {
    window.print();
  }
}
