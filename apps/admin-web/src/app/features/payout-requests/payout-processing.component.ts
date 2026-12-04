/**
 * SA-M11-S12 Finance / Payout Processing (designs 47, 48 top), status "Awaiting Processing".
 * The Process Payout form validates method, reference and date (payout-requests.logic.ts
 * `validateMarkPaid`); "Save as Draft" keeps the form without a status change; "Make as Paid" moves
 * PROCESSING → PAID and opens Settlement & Reconciliation.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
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
  formatRupees,
  maskAccount,
  remarksCounter,
  stageAllows,
  stagePath,
  sumPaise,
  todayIst,
  validateMarkPaid,
  type MarkPaidDraft,
  type PaymentMethodId,
} from './payout-requests.logic';
import type { MockDocument } from './payout-requests.mock';
import { PayoutRequestsService, newIdempotencyKey } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';
import { PayoutTimelineComponent, type TimelineItem } from './payout-timeline.component';

const METHODS: readonly PaymentMethodId[] = ['BANK_TRANSFER', 'IMPS', 'UPI'];

@Component({
  selector: 'tohfa-payout-processing',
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
      table { width: 100%; border-collapse: collapse; font-size: var(--fs-badge); }
      th { text-align: left; padding: var(--space-8) var(--space-12); }
      th:last-child, td:last-child { text-align: right; }
      td { padding: var(--space-10) var(--space-12); border-bottom: var(--border-divider); }
      tfoot td { background: var(--tohfa-amber-tint); font-weight: var(--fw-xbold); color: var(--tohfa-brown); border-bottom: none; }
      .tbl-wrap { padding: 0 var(--space-12) var(--space-12); }
      .tbl-wrap td:last-child { font-weight: var(--fw-bold); }
      .side-note { align-items: flex-start; }
      .side-note strong { display: block; }
      .draft-flash { text-align: center; }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <tohfa-payout-header-strip [heading]="S.FARMER_PAYOUT" [subheading]="S.requestIdLine(v.payout.requestId)" [facts]="facts()" />

      <tohfa-payout-stage-notice [id]="page.id()" stage="processing" [status]="v.state.status" />

      <div class="grid-3">
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">person</span>{{ S.FARMER_REQUEST_DETAILS }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.FARMER }}</dt><dd>{{ v.payout.farmer.name }}</dd></div>
              <div class="row"><dt>{{ S.FARMER_ID }}</dt><dd>{{ v.payout.farmer.id }}</dd></div>
              <div class="row"><dt>{{ S.REQUESTED_BY_TITLE }}</dt><dd>{{ v.payout.requestedBy }}</dd></div>
              <div class="row"><dt>{{ S.APPROVAL_DATE }}</dt><dd>{{ v.payout.times.approved }}</dd></div>
              <div class="row"><dt>{{ S.PAYOUT_PURPOSE }}</dt><dd>{{ v.payout.purpose }}</dd></div>
            </dl>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">layers</span>{{ S.PAYOUT_BREAKDOWN }}</h2>
            <div class="tbl-wrap">
              <table>
                <thead>
                  <tr><th class="tohfa-table-header">{{ S.DESCRIPTION_COL }}</th><th class="tohfa-table-header">{{ S.AMOUNT_COL }}</th></tr>
                </thead>
                <tbody>
                  <tr *ngFor="let b of v.payout.breakdown"><td>{{ b.label }}</td><td>{{ fmt(b.amountPaise) }}</td></tr>
                </tbody>
                <tfoot>
                  <tr><td>{{ S.TOTAL_PAYOUT_AMOUNT }}</td><td>{{ total() }}</td></tr>
                </tfoot>
              </table>
            </div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">receipt_long</span>{{ S.PAYMENT_SETTLEMENT_DETAILS }}</h2>
            <tohfa-payout-progress [steps]="progress()" />
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">description</span>{{ S.documentsCount(S.SUPPORTING_DOCUMENTS, v.payout.supportingDocuments.length) }}
            </h2>
            <div class="panel-body">
              <tohfa-payout-documents [documents]="v.payout.supportingDocuments" (view)="viewing.set($event)" (download)="download($event)" />
            </div>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">history</span>{{ S.TRANSACTION_TIMELINE }}</h2>
            <div class="panel-body"><tohfa-payout-timeline [items]="timeline()" /></div>
          </section>
        </div>

        <div class="col">
          <form class="tohfa-card panel" (ngSubmit)="markPaid()" novalidate>
            <h2 class="panel-head plain"><span class="material-symbols-outlined icon-s" aria-hidden="true">play_circle</span>{{ S.PROCESS_PAYOUT }}</h2>
            <div class="panel-body">
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="pp-method">{{ S.PAYMENT_METHOD }}</label>
                <select id="pp-method" name="method" class="tohfa-input" [disabled]="!canAct()" [ngModel]="draft().method" (ngModelChange)="patch({ method: $event })">
                  <option *ngFor="let m of methods" [ngValue]="m">{{ S.METHOD[m] }}</option>
                </select>
                <span class="field-error" *ngIf="shown().method as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <div class="field">
                <label class="tohfa-label" for="pp-bank">{{ S.BANK_ACCOUNT_FARMER }}</label>
                <textarea id="pp-bank" class="tohfa-input" readonly rows="2" [value]="bankLine()"></textarea>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="pp-ref">{{ S.PAYMENT_REFERENCE_NO }}</label>
                <input id="pp-ref" name="reference" class="tohfa-input" [disabled]="!canAct()" [ngModel]="draft().reference" (ngModelChange)="patch({ reference: $event })" />
                <span class="field-error" *ngIf="shown().reference as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <div class="field">
                <label class="tohfa-label tohfa-label-required" for="pp-date">{{ S.PAYMENT_DATE }}</label>
                <input id="pp-date" name="paymentDate" type="date" class="tohfa-input" [max]="today" [disabled]="!canAct()" [ngModel]="draft().paymentDate" (ngModelChange)="patch({ paymentDate: $event })" />
                <span class="field-error" *ngIf="shown().paymentDate as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <div class="field">
                <label class="tohfa-label" for="pp-remarks">{{ S.REMARKS_OPTIONAL }}</label>
                <textarea id="pp-remarks" name="remarks" class="tohfa-input" [maxLength]="remarksMax" [disabled]="!canAct()" [ngModel]="draft().remarks" (ngModelChange)="patch({ remarks: $event })"></textarea>
                <span class="counter">{{ counter() }}</span>
                <span class="field-error" *ngIf="shown().remarks as e" role="alert">{{ S.FIELD_ERROR[e] }}</span>
              </div>
              <div class="field">
                <button type="button" class="tohfa-btn tohfa-btn-cancel btn-block" (click)="saveDraft()" [disabled]="!canAct()">{{ S.SAVE_AS_DRAFT }}</button>
              </div>
              <div class="field">
                <button type="submit" class="tohfa-btn tohfa-btn-primary-l btn-block" [disabled]="!canAct() || busy()">
                  <span class="material-symbols-outlined icon-s" aria-hidden="true">check</span>{{ S.MAKE_AS_PAID }}
                </button>
              </div>
              <p class="flash draft-flash" role="status" *ngIf="flash()">{{ flash() }}</p>
              <p class="field-error" role="alert" *ngIf="error()">{{ error() }}</p>
            </div>
          </form>
          <div class="note ok side-note">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">info</span>
            <span><strong>{{ S.NOTE }}</strong><p>{{ S.PAID_NOTE }}</p></span>
          </div>
        </div>
      </div>

      <div class="actions">
        <a class="tohfa-btn tohfa-btn-secondary" [routerLink]="stagePath(page.id(), 'details')">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">chevron_left</span>{{ S.BACK_TO_REQUEST_DETAILS }}
        </a>
      </div>

      <tohfa-document-viewer-dialog *ngIf="viewing() as d" [document]="d" [view]="v" (closed)="viewing.set(null)" />
    </ng-container>
  `,
})
export class PayoutProcessingComponent {
  protected readonly S = S;
  protected readonly stagePath = stagePath;
  protected readonly methods = METHODS;
  protected readonly remarksMax = REMARKS_MAX;
  protected readonly today = todayIst();
  private readonly service = inject(PayoutRequestsService);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  protected readonly page = injectPayoutPage('processing');

  protected readonly draft = signal<MarkPaidDraft>({ method: '', reference: '', paymentDate: '', remarks: '' });
  protected readonly submitted = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly flash = signal('');
  protected readonly viewing = signal<MockDocument | null>(null);
  private pendingKey: string | null = null;
  private loadedFor = '';

  constructor() {
    // Prefill once per payout: the saved draft, else design 47's values (a retry's new reference).
    effect(() => {
      const v = this.page.view();
      if (!v || this.loadedFor === v.state.id) return;
      this.loadedFor = v.state.id;
      const defaults = v.payout.processingDefaults;
      const initial: MarkPaidDraft = v.state.paidDraft ?? {
        method: v.state.method,
        reference: v.state.retryReference ?? defaults.reference,
        paymentDate: defaults.paymentDate,
        remarks: v.state.paymentRemarks || defaults.remarks,
      };
      untracked(() => this.draft.set({ ...initial }));
    }, { allowSignalWrites: true });
  }

  protected readonly errors = computed(() => validateMarkPaid(this.draft(), this.today));
  /** Errors appear after the first Make as Paid attempt, not while the user is still typing. */
  protected readonly shown = computed(() => (this.submitted() ? this.errors() : {}));
  protected readonly counter = computed(() => remarksCounter(this.draft().remarks));
  protected readonly canAct = computed(() => {
    const status = this.page.view()?.state.status;
    return !!status && stageAllows('processing', status) && this.rbac.canMutate('payout.farmer.initiate');
  });
  protected readonly total = computed(() => formatRupees(sumPaise((this.page.view()?.payout.breakdown ?? []).map((b) => b.amountPaise))));
  protected readonly bankLine = computed(() => {
    const a = this.page.view()?.payout.payoutAccount;
    return a ? S.accountIfsc(maskAccount(a.accountLast4, 'stars'), a.ifsc) : '';
  });

  protected readonly facts = computed<StripFact[]>(() => {
    const v = this.page.view();
    if (!v) return [];
    return [
      { label: S.STATUS_HEAD, value: S.STATUS.PROCESSING, tone: 'warn', icon: 'sync' },
      { label: S.APPROVED_AMOUNT, value: this.total() },
      { label: S.FARMER, value: v.payout.farmer.name },
      { label: S.FARMER_ID, value: v.payout.farmer.id },
      { label: S.ZONE, value: v.payout.farmer.zone },
    ];
  });

  protected readonly progress = computed<ProgressStep[]>(() => {
    const t = this.page.view()?.payout.times;
    return [
      { label: S.STEP_APPROVED, sub: [t?.approved ?? ''], state: 'done' },
      { label: S.STEP_IN_PROCESSING, sub: [S.BY_FINANCE_TEAM], state: 'current' },
      { label: S.STEP_PAID, sub: [S.NOT_YET], state: 'todo' },
      { label: S.STEP_SETTLED, sub: [S.NOT_YET], state: 'todo' },
    ];
  });

  protected readonly timeline = computed<TimelineItem[]>(() => {
    const t = this.page.view()?.payout.times;
    return [
      { title: S.TL_APPROVAL_COMPLETED, text: `${S.TL_APPROVAL_COMPLETED_TEXT} ${t?.approved ?? ''}`, state: 'done' },
      { title: S.TL_IN_FINANCE, text: `${S.TL_IN_FINANCE_TEXT} ${t?.processing ?? ''}`, state: 'current' },
      { title: S.TL_PAYMENT_COMPLETED, text: S.TL_PAYMENT_COMPLETED_TEXT, state: 'todo' },
      { title: S.TL_SETTLEMENT_COMPLETED, text: S.TL_SETTLEMENT_COMPLETED_TEXT, state: 'todo' },
    ];
  });

  protected fmt(paise: number): string {
    return formatRupees(paise);
  }

  protected patch(change: Partial<MarkPaidDraft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
    this.flash.set('');
  }

  protected download(doc: MockDocument): void {
    const v = this.page.view();
    if (v) downloadDocument(doc, v);
  }

  protected saveDraft(): void {
    if (!this.canAct()) return;
    this.service.saveDraft(this.page.id(), this.draft()).subscribe({
      next: (v) => {
        this.page.view.set(v);
        this.flash.set(S.DRAFT_SAVED);
      },
      error: () => this.error.set(S.ACTION_FAILED),
    });
  }

  protected markPaid(): void {
    this.submitted.set(true);
    this.flash.set('');
    if (!this.canAct() || this.busy() || Object.keys(this.errors()).length > 0) return;
    this.busy.set(true);
    this.error.set('');
    this.pendingKey ??= newIdempotencyKey();
    const id = this.page.id();
    this.service.markPaid(id, { ...this.draft(), reference: this.draft().reference.trim() }, this.pendingKey).subscribe({
      next: () => {
        this.pendingKey = null;
        this.busy.set(false);
        void this.router.navigate(stagePath(id, 'settlement'));
      },
      error: () => {
        this.pendingKey = null;
        this.busy.set(false);
        this.error.set(S.ACTION_FAILED);
      },
    });
  }
}
