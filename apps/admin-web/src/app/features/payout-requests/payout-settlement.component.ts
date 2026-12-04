/**
 * SA-M11-S13 Payout Settlement & Reconciliation (designs 48 bottom, 49, 50 top), status
 * "Paid — Awaiting Settlement". "Make as settled" stays disabled until every checklist item is ticked
 * and the bank confirmation date, settlement reference / UTR and reconciliation remarks are valid
 * (payout-requests.logic.ts `validateSettlement`); it moves PAID → SETTLED and opens the settled view.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DocumentViewerDialogComponent } from './document-viewer-dialog.component';
import { downloadDocument } from './payout-document-content';
import { PayoutDocumentsComponent } from './payout-documents.component';
import { PayoutHeaderStripComponent, type StripFact } from './payout-header-strip.component';
import { injectPayoutPage } from './payout-page';
import { PayoutProgressComponent, type ProgressStep } from './payout-progress.component';
import {
  REMARKS_MAX,
  canSettle,
  formatDate,
  formatRupees,
  maskAccount,
  remarksCounter,
  stageAllows,
  stagePath,
  todayIst,
  validateSettlement,
} from './payout-requests.logic';
import type { MockDocument } from './payout-requests.mock';
import { PayoutRequestsService, newIdempotencyKey } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';
import { PayoutTimelineComponent, type TimelineItem } from './payout-timeline.component';

@Component({
  selector: 'tohfa-payout-settlement',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    DocumentViewerDialogComponent,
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
      .recorded { align-items: flex-start; }
      .recorded strong { display: block; color: var(--tohfa-brown); }
      .proof-label { margin: var(--space-8) 0; font-size: var(--fs-badge); font-weight: var(--fw-bold); }
      .checklist { list-style: none; margin: 0; padding: var(--space-12) var(--space-16) var(--space-16); display: flex; flex-direction: column; gap: var(--space-12); }
      .checklist label { display: flex; gap: var(--space-10); align-items: center; font-size: var(--fs-badge); cursor: pointer; }
      .grid-2 { grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr); }
      @media (max-width: 1100px) { .top { grid-template-columns: minmax(0, 1fr); } }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <tohfa-payout-header-strip [heading]="S.FARMER_PAYOUT" [subheading]="S.requestIdLine(v.payout.requestId)" [facts]="facts()" />

      <tohfa-payout-stage-notice [id]="page.id()" stage="settlement" [status]="v.state.status" />

      <div class="top">
        <section class="tohfa-card panel">
          <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">share</span>{{ S.PAYMENT_PROGRESS }}</h2>
          <tohfa-payout-progress [steps]="progress()" />
        </section>
        <div class="note recorded">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">info</span>
          <span><strong>{{ S.PAID_RECORDED_TITLE }}</strong><p>{{ S.paidRecordedText(amount()) }}</p></span>
        </div>
      </div>

      <div class="grid-2">
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">credit_card</span>{{ S.PAYMENT_CONFIRMATION }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.PAYMENT_METHOD }}</dt><dd>{{ S.METHOD[v.state.method] }}</dd></div>
              <div class="row"><dt>{{ S.BANK_ACCOUNT_FARMER }}</dt><dd>{{ S.accountOnly(account()) }}</dd></div>
              <div class="row"><dt>{{ S.PAYMENT_REFERENCE_UTR }}</dt><dd>{{ paid().reference }}</dd></div>
              <div class="row"><dt>{{ S.PAYMENT_DATE }}</dt><dd>{{ paidDate() }}</dd></div>
              <div class="row"><dt>{{ S.PAID_AMOUNT }}</dt><dd class="money-amber">{{ amount() }}</dd></div>
              <div class="row"><dt>{{ S.PAYMENT_RECORDED_BY }}</dt><dd>{{ v.payout.recordedBy }}</dd></div>
            </dl>
            <div class="panel-body">
              <p class="proof-label">{{ S.PAYMENT_PROOF }}</p>
              <tohfa-payout-documents [documents]="proof()" (view)="viewing.set($event)" (download)="download($event)" />
            </div>
          </section>

          <form class="tohfa-card panel" (ngSubmit)="settle()" novalidate>
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">balance</span>{{ S.SETTLEMENT_RECONCILIATION }}</h2>
            <div class="panel-body">
              <div class="field">
                <span class="tohfa-label">{{ S.SETTLEMENT_STATUS }}</span>
                <span><span class="tohfa-badge tohfa-badge-warning">{{ S.PENDING_CONFIRMATION }}</span></span>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="st-date">{{ S.BANK_CONFIRMATION_DATE }}</label>
                <input id="st-date" name="confirmationDate" type="date" class="tohfa-input" [min]="paid().paymentDate" [max]="today" [disabled]="!canAct()"
                  [ngModel]="confirmationDate()" (ngModelChange)="confirmationDate.set($event)" (blur)="touch('confirmationDate')" />
                <span class="field-error" *ngIf="shown().confirmationDate as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="st-utr">{{ S.SETTLEMENT_REF_UTR }}</label>
                <input id="st-utr" name="utr" class="tohfa-input" [placeholder]="S.SETTLEMENT_REF_PLACEHOLDER" [disabled]="!canAct()"
                  [ngModel]="utr()" (ngModelChange)="utr.set($event)" (blur)="touch('utr')" />
                <span class="field-error" *ngIf="shown().utr as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="st-remarks">{{ S.RECONCILIATION_REMARKS }}</label>
                <textarea id="st-remarks" name="remarks" class="tohfa-input" [maxLength]="remarksMax" [placeholder]="S.RECONCILIATION_PLACEHOLDER" [disabled]="!canAct()"
                  [ngModel]="remarks()" (ngModelChange)="remarks.set($event)" (blur)="touch('remarks')"></textarea>
                <span class="counter">{{ counter() }}</span>
                <span class="field-error" *ngIf="shown().remarks as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <p class="note"><span class="material-symbols-outlined icon-s" aria-hidden="true">info</span>{{ S.SETTLE_HINT }}</p>
            </div>
            <button type="submit" hidden aria-hidden="true" tabindex="-1"></button>
          </form>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">checklist</span>{{ S.SETTLEMENT_CHECKLIST }}</h2>
            <ul class="checklist">
              <li *ngFor="let label of checkLabels(); let i = index">
                <label>
                  <input type="checkbox" class="tohfa-checkbox" [disabled]="!canAct()" [checked]="checks()[i]" (change)="toggle(i)" />
                  {{ label }}
                </label>
              </li>
            </ul>
            <p class="field-error panel-body" *ngIf="shown().checks as e" role="alert">{{ S.FIELD_ERROR[e] }}</p>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">history</span>{{ S.TRANSACTION_TIMELINE }}</h2>
            <div class="panel-body"><tohfa-payout-timeline [items]="timeline()" /></div>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">verified_user</span>{{ S.AUDIT_INFORMATION }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.CREATED_ON }}</dt><dd>{{ v.payout.audit.createdOn }}</dd></div>
              <div class="row"><dt>{{ S.LAST_UPDATED_ON }}</dt><dd>{{ v.payout.times.paid }}</dd></div>
              <div class="row"><dt>{{ S.LAST_UPDATED_BY }}</dt><dd>{{ v.payout.audit.updatedBy }}</dd></div>
              <div class="row"><dt>{{ S.SOURCE_MODULE }}</dt><dd>{{ v.payout.audit.sourceModule }}</dd></div>
            </dl>
          </section>
        </div>
      </div>

      <p class="field-error" role="alert" *ngIf="error()">{{ error() }}</p>
      <div class="actions split">
        <a class="tohfa-btn tohfa-btn-secondary" [routerLink]="stagePath(page.id(), 'processing')">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">chevron_left</span>{{ S.BACK_TO_PROCESSING }}
        </a>
        <button type="button" class="tohfa-btn tohfa-btn-primary-l" (click)="settle()" [disabled]="!ready() || busy()" [attr.title]="ready() ? null : S.SETTLE_BLOCKED">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">check</span>{{ S.MAKE_AS_SETTLED }}
        </button>
      </div>

      <tohfa-document-viewer-dialog *ngIf="viewing() as d" [document]="d" [view]="v" (closed)="viewing.set(null)" />
    </ng-container>
  `,
})
export class PayoutSettlementComponent {
  protected readonly S = S;
  protected readonly stagePath = stagePath;
  protected readonly remarksMax = REMARKS_MAX;
  protected readonly today = todayIst();
  private readonly service = inject(PayoutRequestsService);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  protected readonly page = injectPayoutPage('settlement');

  protected readonly checks = signal<boolean[]>([false, false, false, false]);
  protected readonly confirmationDate = signal('');
  protected readonly utr = signal('');
  protected readonly remarks = signal('');
  private readonly touched = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly viewing = signal<MockDocument | null>(null);
  private pendingKey: string | null = null;

  /** What Make as Paid recorded, or design 47's values when this screen is opened directly. */
  protected readonly paid = computed(() => this.page.view()?.state.paid ?? this.page.view()?.payout.processingDefaults ?? {
    method: '',
    reference: '',
    paymentDate: '',
    remarks: '',
  });
  protected readonly paidDate = computed(() => formatDate(this.paid().paymentDate));
  protected readonly amount = computed(() => formatRupees(this.page.view()?.payout.produceAmountPaise ?? 0));
  protected readonly account = computed(() => maskAccount(this.page.view()?.payout.payoutAccount.accountLast4 ?? '', 'stars'));
  protected readonly proof = computed(() => (this.page.view()?.payout.settlementDocuments ?? []).filter((d) => d.kind === 'bank-transfer'));
  protected readonly counter = computed(() => remarksCounter(this.remarks()));
  protected readonly checkLabels = computed(() => [S.CHECK_UTR, S.checkAmount(this.amount()), S.CHECK_BANK, S.CHECK_PROOF]);

  private readonly draft = computed(() => ({
    checks: this.checks(),
    confirmationDate: this.confirmationDate(),
    utr: this.utr().trim(),
    remarks: this.remarks(),
  }));
  private readonly errors = computed(() => validateSettlement(this.draft(), this.paid().paymentDate, this.today));
  /** An error shows once its field was left (or Make as settled was attempted). */
  protected readonly shown = computed(() => {
    const t = this.touched();
    const e = this.errors();
    return {
      checks: t.has('checks') ? e.checks : undefined,
      confirmationDate: t.has('confirmationDate') ? e.confirmationDate : undefined,
      utr: t.has('utr') ? e.utr : undefined,
      remarks: t.has('remarks') ? e.remarks : undefined,
    };
  });
  protected readonly canAct = computed(() => {
    const status = this.page.view()?.state.status;
    return !!status && stageAllows('settlement', status) && this.rbac.canMutate('payout.farmer.initiate');
  });
  protected readonly ready = computed(() => this.canAct() && canSettle(this.draft(), this.paid().paymentDate, this.today));

  protected readonly facts = computed<StripFact[]>(() => {
    const v = this.page.view();
    if (!v) return [];
    return [
      { label: S.STATUS_HEAD, value: S.STATUS.PAID, tone: 'warn', icon: 'schedule' },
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
      { label: S.STEP_PAID, sub: [t?.paid ?? ''], state: 'current' },
      { label: S.STEP_SETTLED, sub: [S.PENDING], state: 'todo' },
    ];
  });

  protected readonly timeline = computed<TimelineItem[]>(() => {
    const t = this.page.view()?.payout.times;
    return [
      { title: S.STEP_APPROVED, text: S.TL_APPROVED_TEXT, at: t?.approved ?? '', badge: S.BADGE_COMPLETED, tone: 'success', state: 'done' },
      { title: S.STEP_IN_PROCESSING, text: S.TL_PROCESSING_TEXT, at: t?.processing ?? '', badge: S.BADGE_COMPLETED, tone: 'success', state: 'done' },
      { title: S.STEP_PAID, text: S.TL_PAID_TEXT, at: t?.paid ?? '', badge: S.BADGE_PAID, tone: 'warning', state: 'current' },
      { title: S.TL_AWAITING_SETTLEMENT, text: S.TL_AWAITING_SETTLEMENT_TEXT, at: S.DASH, badge: S.BADGE_PENDING, tone: 'neutral', state: 'todo' },
    ];
  });

  protected touch(field: string): void {
    this.touched.update((t) => new Set([...t, field]));
  }

  protected toggle(i: number): void {
    this.checks.update((c) => c.map((v, j) => (j === i ? !v : v)));
    this.touch('checks');
  }

  protected download(doc: MockDocument): void {
    const v = this.page.view();
    if (v) downloadDocument(doc, v);
  }

  protected settle(): void {
    this.touched.set(new Set(['checks', 'confirmationDate', 'utr', 'remarks']));
    if (!this.ready() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.pendingKey ??= newIdempotencyKey();
    const id = this.page.id();
    this.service.settle(id, this.draft(), this.pendingKey).subscribe({
      next: () => {
        this.pendingKey = null;
        this.busy.set(false);
        void this.router.navigate(stagePath(id, 'settled'));
      },
      error: () => {
        this.pendingKey = null;
        this.busy.set(false);
        this.error.set(S.ACTION_FAILED);
      },
    });
  }
}
