/** Payout Transactions list (mobile PayoutTransactionsListScreen). */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { tap } from 'rxjs';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { PricingSearchComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { PAGE_LIMIT } from './finance-api.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { TRANSACTION_FILTERS, payoutKpis, payoutRow, searchPayouts, type TransactionFilter } from './finance-payouts.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { ft } from './finance.strings';
import type { PayoutListItemDto, PayoutListSummary } from './finance.types';

@Component({
  selector: 'tohfa-fin-payouts',
  standalone: true,
  imports: [...FIN_PARTS, PricingSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.payouts.title')" [subtitle]="t('finance.web.payouts.subtitle')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <div class="ck-filter-shell fin-filters">
      <tohfa-pr-search [placeholder]="t('finance.web.payouts.search')" [(value)]="search"></tohfa-pr-search>
      <div class="chips">
        @for (f of filters; track f) {
          <button type="button" class="chip" [class.selected]="filter() === f" [attr.aria-pressed]="filter() === f" (click)="filter.set(f)">{{ chip(f) }}</button>
        }
      </div>
    </div>
    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else {
      @if (rows().length === 0) {
        <tohfa-pr-empty [title]="t('finance.web.payouts.empty')"></tohfa-pr-empty>
      } @else {
        <tohfa-fin-records [rows]="rows()" (opened)="nav.go({ view: 'payout', id: $event })"></tohfa-fin-records>
      }
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class FinancePayoutsComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly filters = TRANSACTION_FILTERS;
  readonly chip = (f: TransactionFilter): string => ft(`finance.web.payouts.status.${f}`);
  readonly search = signal('');
  readonly filter = signal<TransactionFilter>('All');
  readonly list = new PagedList<PayoutListItemDto>();
  private readonly summary = signal<PayoutListSummary | undefined>(undefined);
  readonly kpis = computed(() => payoutKpis(this.summary(), this.list.items(), this.list.complete()));
  /** A list row carries no produce and no bank: dashes, as on mobile. */
  readonly rows = computed<FinanceRecord[]>(() =>
    searchPayouts(this.list.items().map(payoutRow), this.filter(), this.search()).map((r) => ({
      id: r.id,
      title: `${r.number} · ${r.farmer}`,
      status: this.chip(r.status),
      tone: r.tone,
      amount: r.amount,
      lines: [NO_VALUE, `${NO_VALUE} · ${r.date}`],
    })),
  );

  constructor() {
    this.list.load((cursor) => this.api.payouts({ cursor, limit: PAGE_LIMIT }).pipe(tap((page) => this.summary.set(page.summary))));
  }
}
