/**
 * Individual Payment (designs 45 bottom, 46): a one-time payment to the farmer for the approved
 * purchase. "Process Individual Payment" moves the payout APPROVED → PROCESSING and opens Payout
 * Processing; Cancel returns to the request details. The net payable is summed in integer paise.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { injectPayoutPage } from './payout-page';
import {
  REMARKS_MAX,
  formatRupees,
  maskAccount,
  remarksCounter,
  stageAllows,
  stagePath,
  sumPaise,
  type PaymentMethodId,
} from './payout-requests.logic';
import { PayoutRequestsService, newIdempotencyKey } from './payout-requests.service';
import { PAYOUT_REQUEST_STRINGS as S } from './payout-requests.strings';
import { PAYOUT_SHARED_STYLES } from './payout-requests.styles';
import { PayoutStageNoticeComponent } from './payout-stage-notice.component';

const METHODS: readonly PaymentMethodId[] = ['BANK_TRANSFER', 'IMPS', 'UPI'];

@Component({
  selector: 'tohfa-payout-individual-payment',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, PayoutStageNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    PAYOUT_SHARED_STYLES,
    `
      .payee { display: flex; align-items: center; justify-content: space-between; gap: var(--space-16); padding: var(--space-16) var(--space-18); }
      .payee-left { display: flex; gap: var(--space-12); align-items: center; }
      .payee-left p { margin: var(--space-4) 0; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .total { text-align: right; }
      .total small { display: block; font-size: var(--fs-badge-s); color: var(--tohfa-slate); }
      .total strong { font-size: var(--fs-kpi); font-weight: var(--fw-xbold); color: var(--ok); }
      .bank { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-14); padding: var(--space-14) var(--space-16); }
      .bank .strip-value { font-size: var(--fs-cell); }
      .grid-2 { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); }
    `,
  ],
  template: `
    <ng-container *ngIf="page.view() as v">
      <header class="page-head">
        <div class="head-left">
          <span class="head-chip material-symbols-outlined" aria-hidden="true">payments</span>
          <div>
            <h1 class="page-title">{{ S.PAY_TITLE }}</h1>
            <p class="page-subtitle">{{ S.PAY_SUBTITLE }}</p>
          </div>
        </div>
      </header>

      <tohfa-payout-stage-notice [id]="page.id()" stage="pay" [status]="v.state.status" />

      <section class="tohfa-card payee">
        <div class="payee-left">
          <span class="avatar" aria-hidden="true">{{ v.payout.farmer.initials }}</span>
          <div>
            <span class="ident-name">{{ v.payout.farmer.name }}</span>
            <p>{{ S.farmerIdLocation(v.payout.farmer.id, v.payout.farmer.location) }}</p>
            <span class="tohfa-badge tohfa-badge-success tohfa-badge-sm">{{ S.BANK_VERIFIED }}</span>
          </div>
        </div>
        <div class="total"><small>{{ S.TOTAL_PAYABLE }}</small><strong>{{ total() }}</strong></div>
      </section>

      <form class="grid-2" (ngSubmit)="submit()" novalidate>
        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">currency_rupee</span>{{ S.PAYOUT_BREAKDOWN }}</h2>
            <dl class="rows">
              <div class="row"><dt>{{ S.PRODUCE_AMOUNT }}</dt><dd>{{ total() }}</dd></div>
              <div class="row hl ok"><dt>{{ S.NET_PAYABLE_AMOUNT }}</dt><dd>{{ total() }}</dd></div>
            </dl>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">account_balance</span>{{ S.BANK_ACCOUNT_DETAILS }}</h2>
            <div class="bank">
              <span><span class="strip-label">{{ S.AC_HOLDER }}</span><span class="strip-value">{{ v.payout.bank.holder }}</span></span>
              <span><span class="strip-label">{{ S.BANK }}</span><span class="strip-value">{{ v.payout.bank.bankName }}</span></span>
              <span><span class="strip-label">{{ S.AC_NO }}</span><span class="strip-value">{{ account() }}</span></span>
              <span><span class="strip-label">{{ S.IFSC }}</span><span class="strip-value">{{ v.payout.bank.ifsc }}</span></span>
            </div>
          </section>
          <p class="field-error" *ngIf="error()" role="alert">{{ error() }}</p>
          <div class="actions">
            <button type="submit" class="tohfa-btn tohfa-btn-primary-l" [disabled]="!canSubmit() || busy()">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">send</span>{{ S.PROCESS_INDIVIDUAL_PAYMENT }}
            </button>
            <a class="tohfa-btn tohfa-btn-cancel" [routerLink]="stagePath(page.id(), 'details')">{{ S.CANCEL }}</a>
          </div>
        </div>

        <div class="col">
          <section class="tohfa-card panel">
            <h2 class="panel-head"><span class="material-symbols-outlined icon-s" aria-hidden="true">account_balance</span>{{ S.PAYMENT_METHOD }}</h2>
            <div class="panel-body">
              <select class="tohfa-input" name="method" [attr.aria-label]="S.PAYMENT_METHOD" [ngModel]="method()" (ngModelChange)="method.set($event)">
                <option *ngFor="let m of methods" [ngValue]="m">{{ S.METHOD[m] }}</option>
              </select>
            </div>
          </section>
          <section class="tohfa-card panel">
            <h2 class="panel-head">
              <span class="material-symbols-outlined icon-s" aria-hidden="true">chat</span>{{ S.PAYMENT_REMARKS }}
              <span class="t-muted">{{ S.OPTIONAL }}</span>
            </h2>
            <div class="panel-body field">
              <textarea
                class="tohfa-input"
                name="remarks"
                [attr.aria-label]="S.PAYMENT_REMARKS"
                [maxLength]="remarksMax"
                [placeholder]="S.ENTER_REMARKS"
                [ngModel]="remarks()"
                (ngModelChange)="remarks.set($event)"
              ></textarea>
              <span class="counter">{{ counter() }}</span>
            </div>
          </section>
        </div>
      </form>
    </ng-container>
  `,
})
export class PayoutIndividualPaymentComponent {
  protected readonly S = S;
  protected readonly stagePath = stagePath;
  protected readonly methods = METHODS;
  protected readonly remarksMax = REMARKS_MAX;
  private readonly service = inject(PayoutRequestsService);
  private readonly rbac = inject(RbacService);
  private readonly router = inject(Router);
  protected readonly page = injectPayoutPage('pay');

  protected readonly method = signal<PaymentMethodId>('BANK_TRANSFER');
  protected readonly remarks = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private pendingKey: string | null = null;

  protected readonly total = computed(() => formatRupees(sumPaise([this.page.view()?.payout.produceAmountPaise ?? 0])));
  protected readonly account = computed(() => maskAccount(this.page.view()?.payout.bank.accountLast4 ?? '', 'stars'));
  protected readonly counter = computed(() => remarksCounter(this.remarks()));
  protected readonly canSubmit = computed(() => {
    const status = this.page.view()?.state.status;
    return !!status && stageAllows('pay', status) && this.rbac.canMutate('payout.farmer.initiate');
  });

  protected submit(): void {
    if (!this.canSubmit() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.pendingKey ??= newIdempotencyKey();
    const id = this.page.id();
    this.service.process(id, { method: this.method(), remarks: this.remarks() }, this.pendingKey).subscribe({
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
