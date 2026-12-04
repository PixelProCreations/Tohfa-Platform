/**
 * SA-M11-S10 Review Farmer Payout (design 64, PY-0002 awaiting approval), with the Approve / Reject
 * decision opening the popups of design 56.
 *
 * Authority (BR-31): the payout amount is compared with `system_config.payout_dual_approval_threshold`;
 * above it the decision needs `payout.approve_above_10k`, at or below `payout.farmer.initiate`, and
 * never from the payout's own initiator (BR-31b). The API re-checks all of it.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { RbacService } from '../../core/rbac.service';
import { DecisionSubmittedDialogComponent, PayoutRejectedDialogComponent, type DecisionSummary } from './decision-dialogs.component';
import { purchaseRows } from './payout-document-content';
import { injectPayoutPage } from './payout-page';
import {
  DECISION_NOTE_MAX,
  formatRupees,
  isSameActor,
  maskAccount,
  remarksCounter,
  requiredApprovalPermission,
  stagePath,
  validateRejection,
} from './payout-requests.logic';
import { PayoutRequestsService, newIdempotencyKey } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';

type Row = { label: string; value: string };
type StepState = 'done' | 'current' | 'todo' | 'rejected';

@Component({
  selector: 'tohfa-payout-review',
  standalone: true,
  imports: [CommonModule, FormsModule, DecisionSubmittedDialogComponent, PayoutRejectedDialogComponent, PayoutStageNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_SHARED_STYLES,
    `
      .hero-head { background: var(--tohfa-page); border: 1px solid var(--tohfa-border); border-radius: var(--r-card); padding: var(--space-16) var(--space-18); }
      .calc-hero {
        display: flex; align-items: center; gap: var(--space-12);
        margin: var(--space-12) var(--space-16) var(--space-4);
        padding: var(--space-14) var(--space-16);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-tint);
        border: 1px solid var(--tohfa-amber-border);
      }
      .calc-hero .chip {
        display: inline-flex; align-items: center; justify-content: center;
        width: var(--space-32); height: var(--space-32);
        border-radius: var(--r-sm); background: var(--tohfa-amber); color: var(--tohfa-surface);
      }
      .calc-hero small { display: block; font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-brown); }
      .calc-hero strong { font-size: var(--fs-page); font-weight: var(--fw-xbold); }
      .copy { background: none; border: none; padding: 0; color: var(--tohfa-muted); cursor: pointer; display: inline-flex; }
      .history { display: grid; grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.4fr); gap: var(--space-12); padding: var(--space-12) var(--space-16) var(--space-16); }
      .history .rows { padding: 0; }
      .vsteps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-24); }
      .vsteps li { position: relative; display: flex; gap: var(--space-8); align-items: center; font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-muted); }
      .vsteps li:not(:last-child)::after {
        content: ''; position: absolute; left: calc(var(--space-18) / 2); top: var(--space-18); height: var(--space-24);
        border-left: 1px solid var(--tohfa-border);
      }
      .vdot {
        display: inline-flex; align-items: center; justify-content: center;
        width: var(--space-18); height: var(--space-18);
        border-radius: var(--r-circle); border: 1px solid var(--tohfa-border); background: var(--tohfa-divider); color: var(--tohfa-surface);
      }
      .vdot .material-symbols-outlined { font-size: var(--fs-badge); }
      .vsteps .done { color: var(--tohfa-ink); }
      .vsteps .done .vdot { background: var(--tohfa-amber); border-color: var(--tohfa-amber); }
      .vsteps .current { color: var(--tohfa-ink); }
      .vsteps .current .vdot { background: var(--tohfa-surface); border-color: var(--tohfa-amber); }
      .vsteps .rejected { color: var(--err); }
      .vsteps .rejected .vdot { background: var(--err); border-color: var(--err); }
      .decision .panel-body { display: flex; flex-direction: column; gap: var(--space-12); }
      .hint { margin: 0; font-size: var(--fs-cap); color: var(--tohfa-slate); }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <tohfa-payout-stage-notice [id]="page.id()" stage="review" [status]="v.state.status" />

      <header class="page-head hero-head">
        <div class="head-left">
          <span class="head-chip material-symbols-outlined" aria-hidden="true">payments</span>
          <div>
            <h1 class="page-title">{{ S.payoutTitle(v.request.payoutNumber) }}</h1>
            <p class="page-subtitle">{{ S.REVIEW_SUBTITLE }}</p>
          </div>
        </div>
        <div class="status-pill" [class.ok]="v.state.status !== 'AWAITING_APPROVAL'" role="status">
          <span>{{ pillTitle() }}</span>
          <small *ngIf="v.state.status === 'AWAITING_APPROVAL'">{{ S.REVIEW_PILL_SUB }}</small>
        </div>
      </header>

      <section class="tohfa-card strip" [attr.aria-label]="S.SUMMARY_REGION">
        <div class="strip-item">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">tag</span>
          <span><span class="strip-label">{{ S.PAYOUT_ID }}</span><span class="strip-value">{{ v.request.payoutNumber }}</span></span>
        </div>
        <div class="strip-item">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">person</span>
          <span><span class="strip-label">{{ S.FARMER }}</span><span class="strip-value">{{ S.farmerWithId(v.request.farmer.name, v.request.farmer.id) }}</span></span>
        </div>
        <div class="strip-item">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">shopping_cart</span>
          <span><span class="strip-label">{{ S.PURCHASE_ORDER_LABEL }}</span><span class="strip-value">{{ v.request.purchase.order }}</span></span>
        </div>
        <div class="strip-item">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">calendar_month</span>
          <span><span class="strip-label">{{ S.REQUESTED_ON_LABEL }}</span><span class="strip-value">{{ v.request.requestedOn }}</span></span>
        </div>
        <div class="strip-item">
          <span class="material-symbols-outlined icon-s" aria-hidden="true">sell</span>
          <span><span class="strip-label">{{ S.PAYOUT_AMOUNT }}</span><span class="strip-value money">{{ net() }}</span></span>
        </div>
      </section>

      <div class="grid-2">
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">person</span>{{ S.SEC_FARMER }}</h2>
            <div class="ident">
              <div class="ident-left">
                <span class="avatar material-symbols-outlined" aria-hidden="true">person</span>
                <span class="ident-name">{{ v.request.farmer.name }}</span>
                <span class="tag">{{ v.request.farmer.id }}</span>
                <span class="tohfa-badge tohfa-badge-success tohfa-badge-sm">{{ S.ACTIVE_FARMER }}</span>
              </div>
              <dl class="rows">
                <div class="row"><dt>{{ S.FARMER_ID }}</dt><dd>{{ v.request.farmer.id }}</dd></div>
                <div class="row"><dt>{{ S.FARMER_NAME }}</dt><dd>{{ v.request.farmer.name }}</dd></div>
                <div class="row"><dt>{{ S.REGISTERED_CONTACT }}</dt><dd>{{ v.request.farmer.contactMasked }}</dd></div>
                <div class="row">
                  <dt>{{ S.VERIFIED_PAYOUT_ACCOUNT }}</dt>
                  <dd>{{ account() }} <span class="tohfa-badge tohfa-badge-success tohfa-badge-sm">{{ S.VERIFIED }}</span></dd>
                </div>
              </dl>
            </div>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">shopping_cart</span>{{ S.SEC_PURCHASE }}</h2>
            <div class="ident">
              <div class="ident-left">
                <span class="photo material-symbols-outlined" [attr.aria-label]="S.PRODUCE_PHOTO">image</span>
                <span class="ident-name">{{ v.request.purchase.order }}</span>
                <span class="tag">{{ S.goodsReceiptLine(v.request.purchase.goodsReceipt) }}</span>
                <span class="tohfa-badge tohfa-badge-success tohfa-badge-sm">{{ S.RECEIVED }}</span>
              </div>
              <dl class="rows">
                <div class="row" *ngFor="let r of purchaseRows()"><dt>{{ r.label }}</dt><dd>{{ r.value }}</dd></div>
              </dl>
            </div>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">calculate</span>{{ S.SEC_CALCULATION }}</h2>
            <div class="calc-hero">
              <span class="chip material-symbols-outlined" aria-hidden="true">account_balance_wallet</span>
              <span><small>{{ S.NET_PAYABLE_AMOUNT }}</small><strong>{{ net() }}</strong></span>
            </div>
            <dl class="rows">
              <div class="row"><dt>{{ S.ACCEPTED_PRODUCE_VALUE }}</dt><dd>{{ money(v.request.calculation.acceptedValuePaise) }}</dd></div>
              <div class="row">
                <dt>{{ S.APPROVED_ADJUSTMENTS }}<span class="material-symbols-outlined icon-s t-muted" [attr.title]="S.ADJUSTMENTS_HINT">info</span></dt>
                <dd>{{ money(v.request.calculation.adjustmentsPaise) }}</dd>
              </div>
              <div class="row"><dt>{{ S.NET_PAYABLE_LOWER }}</dt><dd>{{ net() }}</dd></div>
              <div class="row"><dt>{{ S.CURRENCY }}</dt><dd>{{ v.request.calculation.currency }}</dd></div>
              <div class="row">
                <dt>{{ S.CALCULATION_REFERENCE }}</dt>
                <dd>
                  {{ v.request.calculation.reference }}
                  <button type="button" class="copy" (click)="copy(v.request.calculation.reference)" [attr.aria-label]="S.COPY" [attr.title]="copied() ? S.COPIED : S.COPY">
                    <span class="material-symbols-outlined icon-s">{{ copied() ? 'check' : 'content_copy' }}</span>
                  </button>
                </dd>
              </div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">account_tree</span>{{ S.SEC_APPROVAL_HISTORY }}</h2>
            <div class="history">
              <ol class="vsteps">
                <li *ngFor="let s of steps()" [class]="s.state">
                  <span class="vdot" aria-hidden="true">
                    <span class="material-symbols-outlined" *ngIf="s.state === 'done'">check</span>
                    <span class="material-symbols-outlined" *ngIf="s.state === 'rejected'">close</span>
                  </span>
                  {{ s.label }}
                </li>
              </ol>
              <dl class="rows">
                <div class="row"><dt>{{ S.REQUESTED_BY }}</dt><dd>{{ v.request.requestedBy }}</dd></div>
                <div class="row"><dt>{{ S.REQUESTED_ON }}</dt><dd>{{ v.request.requestedOn }}</dd></div>
                <div class="row">
                  <dt>{{ S.APPROVAL }}</dt>
                  <dd><span class="tohfa-badge tohfa-badge-sm" [ngClass]="approvalBadge().cls">{{ approvalBadge().text }}</span></dd>
                </div>
                <div class="row"><dt>{{ S.APPROVER }}</dt><dd>{{ v.request.approver }}</dd></div>
                <div class="row"><dt>{{ S.REJECTION_REASON }}</dt><dd>{{ v.state.status === 'REJECTED' ? v.state.decisionNote : S.DASH }}</dd></div>
                <div class="row"><dt>{{ S.PROCESSING_REFERENCE }}</dt><dd>{{ S.DASH }}</dd></div>
              </dl>
            </div>
          </section>
        </div>
      </div>

      <section class="tohfa-card panel decision" *ngIf="v.state.status === 'AWAITING_APPROVAL'">
        <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">gavel</span>{{ S.DECISION_TITLE }}</h2>
        <div class="panel-body">
          <p class="note"><span class="material-symbols-outlined icon-s" aria-hidden="true">info</span>{{ dualNote() }}</p>
          <div class="field">
            <label class="tohfa-label" for="decision-remarks">{{ S.DECISION_REMARKS }}</label>
            <textarea
              id="decision-remarks"
              class="tohfa-input"
              [maxLength]="noteMax"
              [placeholder]="S.DECISION_REMARKS_PLACEHOLDER"
              [ngModel]="remarks()"
              (ngModelChange)="remarks.set($event); rejectTried.set(false)"
              [disabled]="!canDecide()"
            ></textarea>
            <span class="counter">{{ counter() }}</span>
            <span class="field-error" *ngIf="rejectTried() && rejectError()" role="alert">{{ S.REJECT_REMARKS_REQUIRED }}</span>
            <p class="hint">{{ S.DECISION_REMARKS_HINT }}</p>
          </div>
          <p class="field-error" *ngIf="sameActor()" role="alert">{{ S.SAME_ACTOR }}</p>
          <p class="field-error" *ngIf="!sameActor() && !canDecide()">{{ S.READ_ONLY }}</p>
          <p class="field-error" *ngIf="error()" role="alert">{{ error() }}</p>
          <div class="actions end">
            <button type="button" class="tohfa-btn tohfa-btn-danger-l" (click)="reject()" [disabled]="!canDecide() || busy()">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">close</span>{{ S.REJECT }}
            </button>
            <button type="button" class="tohfa-btn tohfa-btn-primary-l" (click)="approve()" [disabled]="!canDecide() || busy()">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">check</span>{{ S.APPROVE }}
            </button>
          </div>
        </div>
      </section>

      <tohfa-decision-submitted-dialog
        *ngIf="dialog() === 'approved'"
        [summary]="summary()"
        (closed)="dialog.set(null)"
        (ok)="dialog.set(null)"
        (viewDetails)="goToDetails()"
      />
      <tohfa-payout-rejected-dialog
        *ngIf="dialog() === 'rejected'"
        [summary]="summary()"
        (closed)="dialog.set(null)"
        (back)="goToApprovals()"
      />
    </ng-container>
  `,
})
export class PayoutReviewComponent {
  protected readonly S = S;
  protected readonly noteMax = DECISION_NOTE_MAX;
  private readonly service = inject(PayoutRequestsService);
  private readonly rbac = inject(RbacService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly page = injectPayoutPage('review');
  private readonly config = toSignal(this.service.config());

  protected readonly remarks = signal('');
  protected readonly rejectTried = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly copied = signal(false);
  protected readonly dialog = signal<'approved' | 'rejected' | null>(null);
  /** One key per decision attempt, so a double click replays instead of deciding twice (BR-72). */
  private pendingKey: string | null = null;

  protected readonly netPaise = computed(() => this.page.view()?.request.calculation.netPayablePaise ?? 0);
  protected readonly net = computed(() => formatRupees(this.netPaise(), true));
  protected readonly account = computed(() => maskAccount(this.page.view()?.request.farmer.accountLast4 ?? '', 'dots'));
  protected readonly counter = computed(() => remarksCounter(this.remarks(), DECISION_NOTE_MAX));
  protected readonly rejectError = computed(() => validateRejection(this.remarks()));

  protected readonly sameActor = computed(() => {
    const v = this.page.view();
    const me = this.auth.user()?.id;
    return !!v && !!me && isSameActor(v.request.initiatorId, me);
  });

  protected readonly canDecide = computed(() => {
    const cfg = this.config();
    if (!cfg) return false;
    const code = requiredApprovalPermission(this.netPaise(), cfg.payoutDualApprovalThresholdPaise);
    return this.rbac.canMutate(code) && !this.sameActor();
  });

  protected readonly dualNote = computed(() =>
    S.dualApprovalNote(formatRupees(this.config()?.payoutDualApprovalThresholdPaise ?? 0)),
  );

  protected readonly pillTitle = computed(() => {
    const status = this.page.view()?.state.status ?? 'AWAITING_APPROVAL';
    return status === 'AWAITING_APPROVAL' ? S.REVIEW_PILL : S.STATUS[status];
  });

  protected readonly purchaseRows = computed<Row[]>(() => {
    const v = this.page.view();
    return v ? purchaseRows(v) : [];
  });

  protected readonly steps = computed<{ label: string; state: StepState }[]>(() => {
    const status = this.page.view()?.state.status ?? 'AWAITING_APPROVAL';
    const awaiting = status === 'AWAITING_APPROVAL';
    const rejected = status === 'REJECTED';
    const processed = status === 'PAID' || status === 'SETTLED';
    return [
      { label: S.STEP_REQUESTED, state: 'done' },
      { label: S.STEP_IN_REVIEW, state: awaiting ? 'current' : 'done' },
      { label: S.STEP_APPROVED_REJECTED, state: awaiting ? 'todo' : rejected ? 'rejected' : 'done' },
      { label: S.STEP_PROCESSED, state: processed ? 'done' : 'todo' },
    ];
  });

  protected readonly approvalBadge = computed(() => {
    const status = this.page.view()?.state.status ?? 'AWAITING_APPROVAL';
    if (status === 'AWAITING_APPROVAL') return { text: S.AWAITING_SA_APPROVAL, cls: 'tohfa-badge-warning' };
    if (status === 'REJECTED') return { text: S.STATUS.REJECTED, cls: 'tohfa-badge-danger' };
    return { text: S.STATUS.APPROVED, cls: 'tohfa-badge-success' };
  });

  /** Design 56's popups show the finance-side request (PAY-2026-00128). */
  protected readonly summary = computed<DecisionSummary>(() => {
    const p = this.page.view()?.payout;
    return {
      requestId: p?.requestId ?? '',
      farmer: p?.farmer.name ?? '',
      amount: formatRupees(p?.produceAmountPaise ?? 0),
      decisionDate: p?.decisionDate ?? '',
      decidedBy: p?.decidedBy ?? '',
    };
  });

  protected money(paise: number): string {
    return formatRupees(paise, true);
  }

  protected copy(text: string): void {
    void navigator.clipboard?.writeText(text).then(
      () => this.copied.set(true),
      () => this.copied.set(false),
    );
  }

  protected approve(): void {
    this.decide('approve');
  }

  protected reject(): void {
    this.rejectTried.set(true);
    if (this.rejectError() !== null) return;
    this.decide('reject');
  }

  private decide(kind: 'approve' | 'reject'): void {
    if (!this.canDecide() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.pendingKey ??= newIdempotencyKey();
    const id = this.page.id();
    const note = this.remarks().trim();
    const call = kind === 'approve' ? this.service.approve(id, note, this.pendingKey) : this.service.reject(id, note, this.pendingKey);
    call.subscribe({
      next: (v) => {
        this.page.view.set(v);
        this.pendingKey = null;
        this.busy.set(false);
        this.dialog.set(kind === 'approve' ? 'approved' : 'rejected');
      },
      error: () => {
        this.pendingKey = null;
        this.busy.set(false);
        this.error.set(S.ACTION_FAILED);
      },
    });
  }

  protected goToDetails(): void {
    this.dialog.set(null);
    void this.router.navigate(stagePath(this.page.id(), 'details'));
  }

  protected goToApprovals(): void {
    this.dialog.set(null);
    void this.router.navigate(['/approvals']);
  }
}
