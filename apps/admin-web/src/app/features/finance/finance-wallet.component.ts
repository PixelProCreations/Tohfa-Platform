/**
 * Customer Wallet (mobile WalletFlow): find the customer behind the counter, then open the wallet. The wallet and the
 * cash top-up are Customers Management's own live screens, so money moves in one place only.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { PricingSearchComponent } from '../pricing/pricing-parts.component';
import { Resource, debouncedSearch } from '../produce/produce.resource';
import { lookupQuery } from './finance-cash.logic';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { PERM } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { LookupCustomerDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-wallet',
  standalone: true,
  imports: [...FIN_PARTS, PricingSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.wallet.title')" [subtitle]="t('wallet.lookup.title')">
      <button type="button" class="btn" data-testid="finance.walletHistory" (click)="nav.go({ view: 'wallet-history' })">{{ t('finance.web.wallet.history') }}</button>
      <button type="button" class="btn" data-testid="finance.walletAttention" (click)="nav.go({ view: 'wallet-attention' })">{{ t('finance.web.wallet.attention') }}</button>
      @if (canCloseCash) {
        <button type="button" class="btn" data-testid="finance.dailyCash" (click)="nav.go({ view: 'daily-cash' })">{{ t('dailyCash.title') }}</button>
      }
    </tohfa-fin-header>
    <div class="ck-filter-shell fin-block">
      <tohfa-pr-search [placeholder]="t('wallet.lookup.cashPlaceholder')" [(value)]="search"></tohfa-pr-search>
    </div>
    @if (query() === null) {
      <p class="ck-note ck-note-info">{{ t('wallet.lookup.cashPrompt') }}</p>
    } @else if (found.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="found.error()" (retry)="found.reload()"></tohfa-pr-gate>
    } @else if (found.data()?.items?.length === 0) {
      <tohfa-pr-empty [title]="t('wallet.lookup.cashNoMatch')"></tohfa-pr-empty>
    } @else {
      <h2 class="section-title">{{ t('wallet.lookup.results') }}</h2>
      <section class="card">
        @for (c of found.data()?.items; track c.customerId) {
          <div class="ck-row" data-testid="finance.customer">
            <span class="ck-row-main">
              <span class="name">{{ c.name }}</span>
              <span class="caption">{{ c.customerCode }} · {{ c.mobileMasked }}</span>
            </span>
            <span class="fin-amount" [attr.aria-label]="t('wallet.lookup.walletBalance')">{{ money(c.walletBalance) }}</span>
            @if (canOpenWallet) {
              <button type="button" class="btn btn-sm" data-testid="finance.openWallet" (click)="nav.customerWallet(c.customerId)">{{ t('finance.web.wallet.open') }}</button>
            }
            <button type="button" class="btn btn-sm btn-primary" data-testid="finance.topUp" (click)="nav.customerWallet(c.customerId, 'cash_topup')">{{ t('finance.web.wallet.topUp') }}</button>
          </div>
        }
      </section>
    }
  `,
})
export class FinanceWalletComponent {
  private readonly api = inject(FinanceService);
  private readonly store = inject(FinanceStore);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly money = moneyText;
  readonly canOpenWallet = this.store.can(PERM.customerWallet);
  readonly canCloseCash = this.store.can(PERM.cashClose);

  readonly search = signal('');
  private readonly typed = debouncedSearch(this.search);
  readonly query = computed(() => lookupQuery(this.typed()));
  readonly found = new Resource<{ items: LookupCustomerDto[] }>();

  constructor() {
    effect(
      () => {
        const query = this.query();
        untracked(() => {
          if (query === null) this.found.clear();
          else this.found.load(JSON.stringify(query), () => this.api.lookupCustomers(query));
        });
      },
      { allowSignalWrites: true },
    );
  }
}
