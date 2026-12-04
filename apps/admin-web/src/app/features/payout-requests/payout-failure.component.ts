/**
 * SA-M11-S21 Payout Failure Dashboard (design 37, PY-0002 failed). "Retry Payout" moves the payout
 * FAILED → PROCESSING under a new transaction reference and opens Payout Processing.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { purchaseRows } from './payout-document-content';
import { injectPayoutPage } from './payout-page';
import { formatRupees, maskAccount, stageAllows, stagePath } from './payout-requests.logic';
import { PayoutRequestsService, newIdempotencyKey } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';

@Component({
  selector: 'tohfa-payout-failure',
  standalone: true,
  imports: [CommonModule, PayoutStageNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_SHARED_STYLES,
    `
      .batch { display: flex; align-items: center; gap: var(--space-10); padding: var(--space-12) var(--space-16); font-size: var(--fs-badge); }
      .batch .t-slate { color: var(--tohfa-slate); }
      .batch strong { font-weight: var(--fw-xbold); }
      .attempt {
        display: flex; justify-content: space-between; align-items: flex-start;
        margin: var(--space-12) var(--space-16) 0;
        padding-left: var(--space-10);
        border-left: 1px solid var(--err);
      }
      .attempt strong { display: block; font-size: var(--fs-badge); }
      .attempt small { font-size: var(--fs-badge-s); color: var(--tohfa-muted); }
      .attempt-right { display: flex; flex-direction: column; align-items: flex-end; gap: var(--space-4); font-size: var(--fs-badge); font-weight: var(--fw-xbold); }
      .retry { display: flex; gap: var(--space-12); align-items: center; padding: var(--space-12) var(--space-16) var(--space-16); }
      .retry .note { flex: 1; }
      .retry .note strong { display: block; color: var(--tohfa-ink); }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <header class="page-head">
        <div class="head-left">
          <span class="head-chip material-symbols-outlined" aria-hidden="true">payments</span>
          <h1 class="page-title">{{ S.payoutTitle(v.request.payoutNumber) }}</h1>
        </div>
      </header>

      <tohfa-payout-stage-notice [id]="page.id()" stage="failure" [status]="v.state.status" />

      <div class="tohfa-banner tohfa-banner-danger banner" role="alert" *ngIf="v.state.status === 'FAILED'">
        <span class="material-symbols-outlined icon" aria-hidden="true">cancel</span>
        <div>
          <strong>{{ S.PAYMENT_FAILED }}</strong>
          <p>{{ S.PAYMENT_FAILED_TEXT }}</p>
        </div>
      </div>

      <section class="tohfa-card batch">
        <span class="material-symbols-outlined icon-s t-slate" aria-hidden="true">layers</span>
        <span class="t-slate">{{ S.BATCH_REFERENCE }}</span>
        <strong>{{ v.request.failure.batchReference }}</strong>
      </section>

      <div class="grid-2">
        <section class="tohfa-card panel">
          <h2 class="panel-head">{{ S.F_SEC_FARMER }}</h2>
          <dl class="rows">
            <div class="row"><dt>{{ S.FARMER_ID }}</dt><dd>{{ v.request.farmer.id }}</dd></div>
            <div class="row"><dt>{{ S.FARMER_NAME }}</dt><dd>{{ v.request.farmer.name }}</dd></div>
            <div class="row"><dt>{{ S.REGISTERED_CONTACT }}</dt><dd>{{ S.NOT_SHOWN_HERE }}</dd></div>
            <div class="row"><dt>{{ S.VERIFIED_PAYOUT_ACCOUNT }}</dt><dd>{{ accountLine() }}</dd></div>
          </dl>
        </section>
        <section class="tohfa-card panel">
          <h2 class="panel-head">{{ S.F_SEC_PURCHASE }}</h2>
          <dl class="rows">
            <div class="row" *ngFor="let r of purchase()"><dt>{{ r.label }}</dt><dd>{{ r.value }}</dd></div>
          </dl>
        </section>
        <section class="tohfa-card panel">
          <h2 class="panel-head">{{ S.F_SEC_CALCULATION }}</h2>
          <dl class="rows">
            <div class="row"><dt>{{ S.ACCEPTED_PRODUCE_VALUE }}</dt><dd>{{ money(v.request.calculation.acceptedValuePaise) }}</dd></div>
            <div class="row"><dt>{{ S.APPROVED_ADJUSTMENTS }}</dt><dd>{{ money(v.request.calculation.adjustmentsPaise) }}</dd></div>
            <div class="row"><dt>{{ S.NET_PAYABLE_PLAIN }}</dt><dd>{{ money(v.request.calculation.netPayablePaise) }}</dd></div>
            <div class="row">
              <dt>{{ S.PREVIOUS_ATTEMPT }}</dt>
              <dd><span class="tohfa-badge tohfa-badge-danger tohfa-badge-sm">{{ S.STATUS.FAILED }}</span></dd>
            </div>
            <div class="row"><dt>{{ S.ORIGINAL_TXN_REFERENCE }}</dt><dd>{{ v.request.failure.originalReference }}</dd></div>
          </dl>
        </section>
        <section class="tohfa-card panel">
          <h2 class="panel-head">{{ S.F_SEC_APPROVAL }}</h2>
          <div class="attempt">
            <span><strong>{{ v.request.failure.attemptLabel }}</strong><small>{{ v.request.failure.attemptAt }}</small></span>
            <span class="attempt-right">
              {{ formatRupees(v.request.failure.attemptAmountPaise) }}
              <span class="tohfa-badge tohfa-badge-danger tohfa-badge-sm">{{ S.STATUS.FAILED }}</span>
            </span>
          </div>
          <dl class="rows">
            <div class="row"><dt>{{ S.FAILURE_REASON }}</dt><dd>{{ v.request.failure.reason }}</dd></div>
            <div class="row"><dt>{{ S.PROVIDER_REFERENCE }}</dt><dd>{{ v.request.failure.providerReference }}</dd></div>
          </dl>
        </section>
      </div>

      <section class="tohfa-card panel">
        <h2 class="panel-head plain">{{ S.F_SEC_PAYMENT }}</h2>
        <div class="retry">
          <div class="note">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">autorenew</span>
            <span><strong>{{ S.RETRY_AVAILABLE }}</strong>{{ S.RETRY_TEXT }}</span>
          </div>
          <button type="button" class="tohfa-btn tohfa-btn-primary-l" (click)="retry()" [disabled]="!canRetry() || busy()">
            <span class="material-symbols-outlined icon-s" aria-hidden="true">autorenew</span>{{ S.RETRY_PAYOUT }}
          </button>
        </div>
        <p class="field-error panel-body" *ngIf="error()" role="alert">{{ error() }}</p>
      </section>
    </ng-container>
  `,
})
export class PayoutFailureComponent {
  protected readonly S = S;
  protected readonly formatRupees = formatRupees;
  private readonly service = inject(PayoutRequestsService);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  protected readonly page = injectPayoutPage('failure');

  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private pendingKey: string | null = null;

  protected readonly purchase = computed(() => {
    const v = this.page.view();
    return v ? purchaseRows(v) : [];
  });
  protected readonly accountLine = computed(() => {
    const f = this.page.view()?.request.farmer;
    return f ? S.accountWithBank(maskAccount(f.accountLast4, 'dots'), f.bankName) : '';
  });
  protected readonly canRetry = computed(() => {
    const status = this.page.view()?.state.status;
    return !!status && stageAllows('failure', status) && this.rbac.canMutate('payout.farmer.initiate');
  });

  protected money(paise: number): string {
    return formatRupees(paise, true);
  }

  protected retry(): void {
    if (!this.canRetry() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.pendingKey ??= newIdempotencyKey();
    const id = this.page.id();
    this.service.retry(id, this.pendingKey).subscribe({
      next: () => {
        this.pendingKey = null;
        this.busy.set(false);
        void this.router.navigate(stagePath(id, 'processing'));
      },
      error: () => {
        this.pendingKey = null;
        this.busy.set(false);
        this.error.set(S.ACTION_FAILED);
      },
    });
  }
}
