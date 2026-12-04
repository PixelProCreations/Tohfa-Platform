/**
 * SA-M11-S11 Payout Request Details — Approved, Awaiting Finance (designs 44, 45 top).
 * "Make Individual Payment" opens /payouts/request/:id/pay; it is offered only while the payout is
 * APPROVED and to a role that may move payout money (`payout.farmer.initiate`, spec gap 3).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { purchaseRows } from './payout-document-content';
import { injectPayoutPage } from './payout-page';
import { formatRupees, maskAccount, stageAllows, stagePath } from './payout-requests.logic';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';

type Row = { label: string; value: string };

@Component({
  selector: 'tohfa-payout-request-details',
  standalone: true,
  imports: [CommonModule, RouterLink, PayoutStageNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_SHARED_STYLES,
    `
      .readiness { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-12); padding: var(--space-12) var(--space-16); }
      .readiness .strip-item .icon-s { color: var(--tohfa-slate); }
      .readiness + .note { margin: 0 var(--space-16) var(--space-16); }
      .activity {
        display: grid;
        grid-template-columns: auto repeat(3, minmax(0, 1fr)) auto;
        align-items: center;
        gap: var(--space-16);
        padding: var(--space-14) var(--space-18);
      }
      .activity h2 { margin: 0; display: flex; gap: var(--space-8); align-items: center; font-size: var(--fs-body); font-weight: var(--fw-bold); }
      .activity h2 .icon-s { color: var(--tohfa-amber); }
      .act { display: flex; flex-direction: column; gap: var(--space-4); font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .act strong { font-size: var(--fs-badge); color: var(--tohfa-ink); }
      .act.todo strong { color: var(--tohfa-slate); font-weight: var(--fw-medium); }
      .act-dot {
        display: inline-flex; align-items: center; justify-content: center;
        width: var(--space-18); height: var(--space-18);
        border-radius: var(--r-circle); background: var(--ok); color: var(--tohfa-surface);
      }
      .act.todo .act-dot { background: var(--tohfa-divider); }
      .act-dot .material-symbols-outlined { font-size: var(--fs-badge); }
      @media (max-width: 1100px) { .activity { grid-template-columns: minmax(0, 1fr); } }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <header class="page-head">
        <div class="head-left">
          <span class="head-chip material-symbols-outlined" aria-hidden="true">payments</span>
          <div>
            <h1 class="page-title">{{ S.payoutTitle(v.request.payoutNumber) }}</h1>
            <p class="page-subtitle">{{ S.DETAILS_SUBTITLE }}</p>
          </div>
        </div>
      </header>

      <tohfa-payout-stage-notice [id]="page.id()" stage="details" [status]="v.state.status" />

      <div class="tohfa-banner tohfa-banner-success banner" role="status" *ngIf="v.state.status === 'APPROVED'">
        <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>
        <div>
          <strong>{{ S.APPROVED_BANNER_TITLE }}</strong>
          <p>{{ S.APPROVED_BANNER_TEXT }}</p>
        </div>
      </div>

      <div class="grid-2">
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">person</span>{{ S.SEC_FARMER }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.FARMER_ID }}</dt><dd>{{ v.request.farmer.id }}</dd></div>
              <div class="row"><dt>{{ S.FARMER_NAME }}</dt><dd>{{ v.request.farmer.name }}</dd></div>
              <div class="row"><dt>{{ S.REGISTERED_CONTACT }}</dt><dd>{{ S.NOT_SHOWN_HERE }}</dd></div>
              <div class="row">
                <dt>{{ S.VERIFIED_PAYOUT_ACCOUNT }}</dt>
                <dd><span class="tohfa-badge tohfa-badge-success tohfa-badge-sm">{{ S.VERIFIED }}</span>{{ account() }}</dd>
              </div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">shopping_cart</span>{{ S.SEC_PURCHASE }}</h2>
            <dl class="rows">
              <div class="row" *ngFor="let r of purchaseRows()"><dt>{{ r.label }}</dt><dd>{{ r.value }}</dd></div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">calculate</span>{{ S.SEC_CALCULATION_3 }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.ACCEPTED_PRODUCE_VALUE }}</dt><dd>{{ money(v.request.calculation.acceptedValuePaise) }}</dd></div>
              <div class="row">
                <dt>{{ S.APPROVED_ADJUSTMENTS }}<span class="material-symbols-outlined icon-s t-muted" [attr.title]="S.ADJUSTMENTS_HINT">info</span></dt>
                <dd>{{ money(v.request.calculation.adjustmentsPaise) }}</dd>
              </div>
              <div class="row hl"><dt>{{ S.NET_PAYABLE_AMOUNT }}</dt><dd>{{ net() }}</dd></div>
              <div class="row"><dt>{{ S.CURRENCY }}</dt><dd>{{ v.request.calculation.currency }}</dd></div>
              <div class="row"><dt>{{ S.CALCULATION_REFERENCE }}</dt><dd>{{ v.request.calculation.reference }}</dd></div>
            </dl>
          </section>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">account_tree</span>{{ S.SEC_APPROVAL_HISTORY_5 }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.REQUESTED_BY }}</dt><dd>{{ v.request.requestedBy }}</dd></div>
              <div class="row"><dt>{{ S.REQUESTED_ON }}</dt><dd>{{ v.request.requestedOn }}</dd></div>
              <div class="row"><dt>{{ S.APPROVED_BY }}</dt><dd>{{ approved() ? v.request.approver : S.DASH }}</dd></div>
              <div class="row"><dt>{{ S.APPROVED_ON }}</dt><dd>{{ approved() ? v.request.approvedOn : S.DASH }}</dd></div>
              <div class="row">
                <dt>{{ S.STATUS_LABEL }}</dt>
                <dd><span class="tohfa-badge tohfa-badge-sm" [ngClass]="approved() ? 'tohfa-badge-success' : 'tohfa-badge-warning'">{{ S.STATUS[v.state.status] }}</span></dd>
              </div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">account_balance</span>{{ S.SEC_PAYMENT_INFO }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.PAYMENT_METHOD_LOWER }}</dt><dd>{{ S.BANK_TRANSFER_CONFIGURED }}</dd></div>
              <div class="row"><dt>{{ S.PROVIDER_REFERENCE }}</dt><dd class="t-slate">{{ S.NOT_GENERATED }}</dd></div>
              <div class="row">
                <dt>{{ S.PAYMENT_STATUS }}</dt>
                <dd><span class="tohfa-badge tohfa-badge-warning tohfa-badge-sm">{{ S.AWAITING_PAYMENT_INITIATION }}</span></dd>
              </div>
              <div class="row"><dt>{{ S.INITIATED }}</dt><dd class="t-slate">{{ S.PENDING }}</dd></div>
              <div class="row"><dt>{{ S.PROCESSED }}</dt><dd class="t-slate">{{ S.PENDING }}</dd></div>
              <div class="row">
                <dt>{{ S.RECONCILIATION_STATUS }}</dt>
                <dd><span class="tohfa-badge tohfa-badge-info tohfa-badge-sm">{{ S.NOT_APPLICABLE }}</span></dd>
              </div>
            </dl>
          </section>

          <section class="tohfa-card panel">
            <h2 class="panel-head ok"><span class="material-symbols-outlined icon-s t-ok" aria-hidden="true">check_circle</span>{{ S.PAYMENT_READINESS }}</h2>
            <div class="readiness">
              <div class="strip-item">
                <span class="material-symbols-outlined icon-s" aria-hidden="true">credit_card</span>
                <span><span class="strip-label">{{ S.BENEFICIARY_ACCOUNT }}</span><span class="strip-value">{{ account() }}</span></span>
              </div>
              <div class="strip-item">
                <span class="material-symbols-outlined icon-s" aria-hidden="true">payments</span>
                <span><span class="strip-label">{{ S.AMOUNT }}</span><span class="strip-value">{{ net() }}</span></span>
              </div>
              <div class="strip-item">
                <span class="material-symbols-outlined icon-s" aria-hidden="true">swap_horiz</span>
                <span><span class="strip-label">{{ S.METHOD_LABEL }}</span><span class="strip-value">{{ S.BANK_TRANSFER_API }}</span></span>
              </div>
            </div>
            <p class="note"><span class="material-symbols-outlined icon-s" aria-hidden="true">info</span>{{ S.READINESS_NOTE }}</p>
          </section>
        </div>
      </div>

      <section class="tohfa-card activity">
        <h2><span class="material-symbols-outlined icon-s" aria-hidden="true">event_note</span>{{ S.ACTIVITY_TIMELINE }}</h2>
        <div class="act" *ngFor="let a of v.request.activity; let i = index" [class.todo]="i === 1 && !approved()">
          <span class="act-dot" aria-hidden="true"><span class="material-symbols-outlined">check</span></span>
          <span>{{ a.at }}</span>
          <strong>{{ a.text }}</strong>
        </div>
        <div class="act todo">
          <span class="act-dot" aria-hidden="true"></span>
          <span>{{ S.PENDING }}</span>
          <strong>{{ S.ACTIVITY_PENDING_TEXT }}</strong>
        </div>
        <a
          *ngIf="canPay(); else payDisabled"
          class="tohfa-btn tohfa-btn-primary-l"
          [routerLink]="stagePath(page.id(), 'pay')"
        >
          <span class="material-symbols-outlined icon-s" aria-hidden="true">swap_horiz</span>{{ S.MAKE_INDIVIDUAL_PAYMENT }}
        </a>
        <ng-template #payDisabled>
          <button type="button" class="tohfa-btn tohfa-btn-primary-l" disabled>
            <span class="material-symbols-outlined icon-s" aria-hidden="true">swap_horiz</span>{{ S.MAKE_INDIVIDUAL_PAYMENT }}
          </button>
        </ng-template>
      </section>
    </ng-container>
  `,
})
export class PayoutRequestDetailsComponent {
  protected readonly S = S;
  protected readonly stagePath = stagePath;
  private readonly rbac = inject(RbacService);
  protected readonly page = injectPayoutPage('details');

  protected readonly approved = computed(() => {
    const status = this.page.view()?.state.status;
    return !!status && status !== 'AWAITING_APPROVAL' && status !== 'REJECTED';
  });
  protected readonly canPay = computed(() => {
    const status = this.page.view()?.state.status;
    return !!status && stageAllows('pay', status) && this.rbac.canMutate('payout.farmer.initiate');
  });
  protected readonly net = computed(() => formatRupees(this.page.view()?.request.calculation.netPayablePaise ?? 0, true));
  protected readonly account = computed(() => maskAccount(this.page.view()?.request.farmer.accountLast4 ?? '', 'dots'));
  protected readonly purchaseRows = computed<Row[]>(() => {
    const v = this.page.view();
    return v ? purchaseRows(v) : [];
  });

  protected money(paise: number): string {
    return formatRupees(paise, true);
  }
}
