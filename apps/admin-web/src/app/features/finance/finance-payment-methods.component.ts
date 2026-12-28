/** Payment methods (mobile PaymentMethodsScreen): a local design screen. Mobile stores nothing, so nothing is sent here. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { FinanceNav } from './finance.nav';
import { ft } from './finance.strings';

const METHODS = ['upi', 'card', 'netBanking', 'cash'] as const;
type Method = (typeof METHODS)[number];
const USES = ['customer', 'topUp', 'counter'] as const;
type Use = (typeof USES)[number];

@Component({
  selector: 'tohfa-fin-payment-methods',
  standalone: true,
  imports: [...FIN_PARTS, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.methods.title')"></tohfa-fin-header>
    <section class="card">
      <p class="fin-hero" data-testid="finance.methods.active">{{ active() }}</p>
      <p class="name">{{ t('finance.web.methods.active') }}</p>
      <p class="caption">{{ t('finance.web.methods.disabledCount', { count: methods.length - active() }) }}</p>
    </section>
    <h2 class="section-title">{{ t('finance.web.methods.available') }}</h2>
    <div class="chips fin-block">
      <span class="chip">{{ t('finance.paymentMethod.CASH') }}</span>
      <span class="chip">{{ t('finance.paymentMethod.UPI') }}</span>
      <span class="chip">{{ t('finance.paymentMethod.CARD') }}</span>
      <span class="chip">{{ t('finance.paymentMethod.WALLET') }}</span>
    </div>
    <div class="stack">
      @for (m of methods; track m) {
        <section class="card fin-method">
          <div>
            <h3 class="name">{{ name(m) }}</h3>
            <p class="caption">{{ t(m === 'cash' ? 'finance.web.methods.cashBody' : 'finance.web.methods.onlineBody') }}</p>
          </div>
          <label class="fin-switch">
            <input type="checkbox" role="switch" [attr.data-testid]="'finance.method.' + m" [attr.aria-label]="name(m)" [checked]="on()[m]" (change)="toggle(m)" />
            <span>{{ t(on()[m] ? 'finance.web.methods.on' : 'finance.web.methods.off') }}</span>
          </label>
        </section>
      }
    </div>
    <div class="btn-row">
      <button type="button" class="btn" (click)="nav.back()">{{ t('saFinance.cancel') }}</button>
      <button type="button" class="btn btn-primary" data-testid="finance.methods.save" (click)="asking.set(true)">{{ t('finance.web.methods.save') }}</button>
    </div>

    @if (asking()) {
      <tohfa-produce-modal [title]="t('finance.web.methods.saveTitle')" (closed)="asking.set(false)">
        <p class="caption">{{ t('finance.web.methods.saveBody') }}</p>
        <h3 class="name">{{ t('finance.web.methods.changes') }}</h3>
        @for (use of uses; track use) {
          <label class="kv">
            <span class="kv-label">{{ useName(use) }}</span>
            <span class="fin-switch">
              <input type="checkbox" role="switch" [checked]="allowed()[use]" (change)="allow(use)" />
              <span>{{ t(allowed()[use] ? 'finance.web.methods.enabled' : 'finance.web.methods.off') }}</span>
            </span>
          </label>
        }
        <div class="btn-row">
          <button type="button" class="btn" (click)="asking.set(false)">{{ t('saFinance.cancel') }}</button>
          <button type="button" class="btn btn-primary" data-testid="finance.methods.confirm" (click)="asking.set(false)">{{ t('finance.web.methods.save') }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class FinancePaymentMethodsComponent {
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly methods = METHODS;
  readonly uses = USES;
  readonly asking = signal(false);
  readonly on = signal<Readonly<Record<Method, boolean>>>({ upi: true, card: true, netBanking: true, cash: false });
  readonly allowed = signal<Readonly<Record<Use, boolean>>>({ customer: true, topUp: true, counter: false });
  readonly active = computed(() => METHODS.filter((m) => this.on()[m]).length);
  readonly name = (m: Method): string => ft(`finance.web.methods.${m}`);
  readonly useName = (use: Use): string => ft(`finance.web.methods.use.${use}`);

  toggle(m: Method): void {
    this.on.update((on) => ({ ...on, [m]: !on[m] }));
  }

  allow(use: Use): void {
    this.allowed.update((all) => ({ ...all, [use]: !all[use] }));
  }
}
