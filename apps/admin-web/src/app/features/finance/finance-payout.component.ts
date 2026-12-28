/**
 * One payout (mobile PurchaseOrderPayoutScreen): five read-only sections, then Intimate (BR-229) and Reject (BR-228).
 * The contact and the account are shown masked, exactly as the server sends them. The server decides again on both
 * actions; a button here is only as enabled as the status and the caller's codes allow.
 */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { Resource, inputValue } from '../produce/produce.resource';
import { writeFingerprint } from './finance-api.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { REJECT_REASON_MAX, intimateState, payoutSections, rejectBody, rejectState } from './finance-payouts.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { PayoutDetailDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-payout',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="title()"></tohfa-fin-header>
    @if (id === undefined) {
      <p class="ck-note ck-note-info">{{ t('wiringPayouts.payoutDetail.noPayout') }}</p>
    } @else if (payout.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="payout.error()" (retry)="payout.reload()"></tohfa-pr-gate>
    } @else {
      <div class="grid-2">
        @for (section of sections(); track section.id) {
          <section class="card">
            <h2 class="section-title">{{ section.title }}</h2>
            <tohfa-fin-rows [rows]="section.rows"></tohfa-fin-rows>
          </section>
        }
      </div>
      <section class="card">
        @if (rejecting()) {
          <textarea class="input" rows="3" data-testid="finance.payout.reason" [attr.maxlength]="reasonMax" [placeholder]="t('wiringPayouts.payoutDetail.rejectReasonPlaceholder')" [attr.aria-label]="t('wiringPayouts.payoutDetail.rejectReasonPlaceholder')" [disabled]="store.rejection.pending()" [value]="reason()" (input)="reason.set(read($event))"></textarea>
          <div class="btn-row">
            <button type="button" class="btn" [disabled]="store.rejection.pending()" (click)="cancelReject()">{{ t('wiringPayouts.common.cancel') }}</button>
            <button type="button" class="btn btn-danger" data-testid="finance.payout.rejectConfirm" [disabled]="body() === null || store.rejection.pending()" (click)="reject()">
              {{ store.rejection.pending() ? t('wiringPayouts.payoutDetail.rejecting') : t('wiringPayouts.payoutDetail.rejectConfirm.ok') }}
            </button>
          </div>
        } @else {
          <div class="btn-row">
            <button type="button" class="btn btn-primary" data-testid="finance.payout.intimate" [disabled]="!canIntimate() || intimating()" (click)="askIntimate()">
              {{ intimating() ? t('wiringPayouts.payoutDetail.intimating') : t('finance.web.payout.intimate') }}
            </button>
            <button type="button" class="btn btn-danger" data-testid="finance.payout.reject" [disabled]="!canReject()" (click)="rejecting.set(true)">{{ t('finance.web.payout.reject') }}</button>
            <button type="button" class="btn" data-testid="finance.payout.close" (click)="nav.back()">{{ t('finance.web.payout.close') }}</button>
          </div>
        }
        @if (error(); as message) {
          <p class="ck-note ck-note-error" role="alert" data-testid="finance.payout.error">{{ message }}</p>
        }
      </section>
    }
  `,
})
export class FinancePayoutComponent {
  private readonly api = inject(FinanceService);
  private readonly dialogs = inject(ProduceDialogs);
  readonly nav = inject(FinanceNav);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly read = inputValue;
  readonly reasonMax = REJECT_REASON_MAX;
  readonly id = this.nav.target().id;
  readonly payout = new Resource<PayoutDetailDto>();

  readonly rejecting = signal(false);
  readonly reason = signal('');
  /** The rejection was sent from this form: another payout's failure must not show here. */
  private readonly sent = signal(false);
  readonly intimating = signal(false);
  private readonly intimateFailure = signal<unknown>(null);

  readonly title = computed(() => ft('finance.web.payout.title', { number: this.payout.data()?.payoutNumber ?? '' }).trim());
  readonly sections = computed(() => {
    const p = this.payout.data();
    return p === undefined ? [] : payoutSections(p);
  });
  readonly canReject = computed(() => rejectState(this.payout.data()?.status ?? '', this.store.can));
  readonly canIntimate = computed(() => intimateState(this.payout.data()?.status ?? '', this.store.can));
  readonly body = computed(() => rejectBody(this.reason()));
  readonly error = computed(() => {
    const err = (this.sent() ? this.store.rejection.error() : null) ?? this.intimateFailure();
    return err === null || err === undefined ? null : produceErrorText(err);
  });

  constructor() {
    const id = this.id;
    if (id !== undefined) this.payout.load(id, () => this.api.payout(id));
  }

  cancelReject(): void {
    this.rejecting.set(false);
    this.sent.set(false);
  }

  async reject(): Promise<void> {
    const id = this.id;
    const body = this.body();
    if (id === undefined || body === null || !this.canReject() || this.store.rejection.pending()) return;
    this.intimateFailure.set(null);
    this.sent.set(true);
    const answer = await this.store.rejection.run(writeFingerprint('reject', id, body), (key) => this.api.rejectPayout(id, body, key));
    if (!answer.ok) return;
    this.store.rejection.finish();
    this.rejecting.set(false);
    this.reason.set('');
    this.dialogs.notice(ft('wiringPayouts.payoutDetail.rejected.title'), ft('wiringPayouts.payoutDetail.rejected.body', { code: answer.value.payoutNumber }), 'success');
    this.payout.reload();
  }

  askIntimate(): void {
    const p = this.payout.data();
    if (p === undefined || !this.canIntimate()) return;
    this.dialogs.confirm({
      title: ft('wiringPayouts.payoutDetail.intimateConfirm.title'),
      message: ft('wiringPayouts.payoutDetail.intimateConfirm.body', { code: p.payoutNumber }),
      confirmLabel: ft('wiringPayouts.payoutDetail.intimateConfirm.ok'),
      onConfirm: () => void this.intimate(p.id),
    });
  }

  private async intimate(id: string): Promise<void> {
    if (this.intimating()) return;
    this.intimating.set(true);
    this.intimateFailure.set(null);
    this.sent.set(false);
    try {
      const answer = await firstValueFrom(this.api.intimatePayout(id));
      this.dialogs.notice(ft('wiringPayouts.payoutDetail.intimated.title'), ft('wiringPayouts.payoutDetail.intimated.body', { code: answer.payoutNumber }), 'success');
    } catch (err) {
      this.intimateFailure.set(err);
    } finally {
      this.intimating.set(false);
    }
  }
}
