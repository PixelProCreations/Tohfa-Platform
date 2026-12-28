/** Top-Up History and Needs Attention (mobile TopUpHistoryScreen, WalletAttentionScreen): what the server recorded, read-only. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { PagedList } from '../pricing/pricing.resource';
import { Resource, inputValue } from '../produce/produce.resource';
import { ATTENTION_CATEGORIES, attentionCards, attentionCounts, topUpRow, type AttentionCategory } from './finance-cash.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { searchRows } from './finance-records.logic';
import { PERM } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { CursorPage, FlaggedWalletDto, WalletTxnDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-wallet-history',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.wallet.history')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <div class="ck-filter-shell">
      <div class="pc-toolbar pc-flush">
        <input class="input" type="search" data-testid="finance.topUp.search" [placeholder]="t('finance.web.topUps.search')" [attr.aria-label]="t('finance.web.topUps.search')" [value]="search()" (input)="search.set(read($event))" />
        @if (store.warehouses.data(); as warehouses) {
          <select class="select pc-filter-select" [attr.aria-label]="t('finance.expenseDetail.field.warehouse')" (change)="warehouse.set(read($event))">
            <option value="">{{ t('finance.picker.allWarehouses') }}</option>
            @for (w of warehouses; track w.id) {
              <option [value]="w.id" [selected]="warehouse() === w.id">{{ w.name }}</option>
            }
          </select>
        }
      </div>
    </div>
    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else {
      @if (rows().length === 0) {
        <tohfa-pr-empty [title]="t('wallet.history.empty.title')" [body]="t('wallet.history.empty.subtitle')"></tohfa-pr-empty>
      } @else {
        <tohfa-fin-records [rows]="rows()" [readOnly]="true"></tohfa-fin-records>
      }
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class FinanceWalletHistoryComponent {
  private readonly api = inject(FinanceService);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly read = inputValue;
  readonly search = signal('');
  readonly warehouse = signal('');
  readonly list = new PagedList<WalletTxnDto>();

  /** A ledger row exists only for a completed top-up (BR-129), so nothing here can be a failed one. */
  readonly kpis = computed(() => {
    const count = (match: (row: WalletTxnDto) => boolean): string => (this.list.complete() ? String(this.list.items().filter(match).length) : NO_VALUE);
    return [
      { id: 'topUps', label: ft('finance.web.topUps.total'), value: count(() => true) },
      { id: 'success', label: ft('finance.web.topUps.success'), value: count((r) => r.status === 'COMPLETED') },
      { id: 'failed', label: ft('finance.web.topUps.failed'), value: count((r) => r.status === 'FAILED') },
    ];
  });
  readonly rows = computed<FinanceRecord[]>(() => {
    const warehouse = this.warehouse();
    const rows = this.list.items().map(topUpRow).filter((r) => warehouse === '' || r.warehouseId === warehouse);
    return searchRows(rows, this.search(), (r) => [r.code, r.customer, r.tag]).map((r) => ({
      id: r.id,
      title: r.customer,
      amount: r.amount,
      lines: [r.code, ft('finance.web.topUps.tag', { tag: r.tag }), `${r.when} · ${this.store.warehouseName(r.warehouseId)}`],
    }));
  });

  constructor() {
    this.store.loadWarehouses();
    this.list.load((cursor) => this.api.topUps(cursor));
  }
}

@Component({
  selector: 'tohfa-fin-wallet-attention',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.wallet.attention')"></tohfa-fin-header>
    @if (flagged.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="flagged.error()" (retry)="flagged.reload()"></tohfa-pr-gate>
    } @else {
      <div class="chips fin-block">
        @for (c of categories; track c) {
          <button type="button" class="chip" [attr.data-testid]="'finance.attention.' + c" [class.selected]="category() === c" [attr.aria-pressed]="category() === c" (click)="category.set(c)">{{ chip(c) }}</button>
        }
      </div>
      <div class="pc-cards">
        @for (card of shown(); track card.id) {
          <article class="card" data-testid="finance.flag">
            <div class="row-between">
              <h2 class="name">{{ card.title }}</h2>
              <tohfa-fin-badge [label]="card.badge" [tone]="card.tone"></tohfa-fin-badge>
            </div>
            <p class="pc-line">{{ card.customer }}</p>
            <p class="fin-amount">{{ card.amount }}</p>
            <p class="caption">{{ card.recent }}</p>
            <p class="pc-line">{{ card.description }}</p>
            <p class="caption">{{ t('finance.web.flag.info') }} {{ card.diagnostics }}</p>
            @if (card.category === 'reconciliation' && canCloseCash) {
              <div class="btn-row">
                <button type="button" class="btn" (click)="nav.go({ view: 'daily-cash' })">{{ t('finance.web.flag.openDailyCash') }}</button>
              </div>
            }
          </article>
        }
      </div>
      @if (shown().length === 0) {
        <tohfa-pr-empty [title]="t('wallet.attention.empty.title')" [body]="t('wallet.attention.empty.message')"></tohfa-pr-empty>
      }
    }
  `,
})
export class FinanceWalletAttentionComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly categories = ATTENTION_CATEGORIES;
  readonly canCloseCash = inject(FinanceStore).can(PERM.cashClose);
  readonly category = signal<AttentionCategory>('all');
  readonly flagged = new Resource<CursorPage<FlaggedWalletDto>>();

  private readonly cards = computed(() => attentionCards(this.flagged.data()?.items ?? []));
  private readonly counts = computed(() => attentionCounts(this.cards()));
  readonly shown = computed(() => this.cards().filter((c) => this.category() === 'all' || c.category === this.category()));

  constructor() {
    this.flagged.load('flagged', () => this.api.flaggedWallets());
  }

  chip(category: AttentionCategory): string {
    return `${ft(`finance.web.attention.${category}`)} (${this.counts()[category]})`;
  }
}
