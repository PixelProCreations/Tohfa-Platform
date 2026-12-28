/** Transaction History (mobile TransactionHistoryScreen): one page of invoices, revenue and expenses, newest first. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { Resource } from '../produce/produce.resource';
import { HISTORY_PAGE } from './finance-api.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { historyRows, searchRows } from './finance-records.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { ft } from './finance.strings';
import type { CursorPage, ExpenseDto, InvoiceListItemDto, RevenueListDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-history',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.history.title')"></tohfa-fin-header>
    <tohfa-fin-search [placeholder]="t('finance.web.searchShort')" [counter]="counter" [(value)]="search"></tohfa-fin-search>
    @if (!ready()) {
      <tohfa-pr-gate [ready]="false" [error]="error()" (retry)="load()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      <tohfa-pr-empty [title]="t(search().trim() ? 'wiringFinance.history.noMatch' : 'wiringFinance.history.empty')"></tohfa-pr-empty>
    } @else {
      <tohfa-fin-records [rows]="rows()" (opened)="open($event)"></tohfa-fin-records>
    }
  `,
})
export class FinanceHistoryComponent {
  private readonly api = inject(FinanceService);
  private readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly search = signal('');
  /** One page of each source is loaded, so its length would not be the count. */
  readonly counter = ft('wiringFinance.history.counter', { count: NO_VALUE, warehouses: NO_VALUE });

  private readonly invoices = new Resource<CursorPage<InvoiceListItemDto>>();
  private readonly revenue = new Resource<RevenueListDto>();
  private readonly expenses = new Resource<CursorPage<ExpenseDto>>();
  readonly ready = computed(() => [this.invoices, this.revenue, this.expenses].every((source) => source.data() !== undefined));
  readonly error = computed(() => this.invoices.error() ?? this.revenue.error() ?? this.expenses.error());
  private readonly events = computed(() => historyRows(this.invoices.data()?.items ?? [], this.revenue.data()?.items ?? [], this.expenses.data()?.items ?? []));
  readonly rows = computed<FinanceRecord[]>(() =>
    searchRows(this.events(), this.search(), (e) => [e.title, e.badge, ...e.lines]).map((e) => ({ id: e.id, title: e.title, status: e.badge, tone: e.tone, lines: e.lines })),
  );

  constructor() {
    this.load();
  }

  load(): void {
    this.invoices.load('invoices', () => this.api.invoices(HISTORY_PAGE));
    this.revenue.load('revenue', () => this.api.revenue({ limit: HISTORY_PAGE }));
    this.expenses.load('expenses', () => this.api.historyExpenses());
  }

  open(id: string): void {
    const event = this.events().find((e) => e.id === id);
    if (event !== undefined) this.nav.go(event.target);
  }
}
