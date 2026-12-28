/** Accounts & Finance home (mobile FinanceManagementFlow overview): figures, recent transactions and the "Go to" tiles. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { NO_VALUE, dayOnly } from '../audits/audits-dates.logic';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { Resource } from '../produce/produce.resource';
import { lastDays, todayInIndia } from './finance-dates.logic';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { countText, overviewKpis } from './finance-reports.logic';
import { PERM, canOpen, canOpenPurchases, type FinanceView } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { FinanceReportDto, PayoutDuesDto, RevenueListDto } from './finance.types';

const RECENT = 3;
const RANGES = { last7: 7, last30: 30 } as const;
type RangeKey = keyof typeof RANGES;

interface Tile {
  view: FinanceView | 'purchases';
  icon: string;
  label: Parameters<typeof ft>[0];
}

const TILES: readonly Tile[] = [
  { view: 'profit-loss', icon: 'trending_up', label: 'finance.web.goTo.profitLoss' },
  { view: 'sales-income', icon: 'payments', label: 'finance.web.goTo.salesIncome' },
  { view: 'expenses', icon: 'receipt', label: 'finance.web.goTo.expenses' },
  { view: 'purchases', icon: 'shopping_cart', label: 'finance.web.goTo.purchases' },
  { view: 'dues', icon: 'schedule', label: 'finance.web.goTo.dues' },
  { view: 'wallet', icon: 'account_balance_wallet', label: 'finance.web.goTo.wallet' },
  { view: 'invoices', icon: 'description', label: 'finance.web.goTo.invoices' },
  { view: 'returns', icon: 'assignment_return', label: 'finance.web.goTo.returns' },
  { view: 'payouts', icon: 'list_alt', label: 'finance.web.goTo.payouts' },
  { view: 'batches', icon: 'layers', label: 'finance.web.goTo.batches' },
  { view: 'history', icon: 'history', label: 'finance.web.goTo.history' },
  { view: 'reports', icon: 'download', label: 'finance.web.goTo.reports' },
  { view: 'payment-methods', icon: 'credit_card', label: 'finance.web.goTo.paymentMethods' },
];

@Component({
  selector: 'tohfa-fin-overview',
  standalone: true,
  imports: [...FIN_PARTS, ProduceModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.title')">
      <button type="button" class="btn" data-testid="finance.range" (click)="picking.set(true)">
        <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
        <span>{{ rangeLabel() }}</span>
      </button>
      <button type="button" class="btn" disabled data-testid="finance.download" [attr.aria-label]="t('finance.web.overview.download')" [title]="t('finance.web.overview.download')">
        <span class="material-symbols-outlined" aria-hidden="true">download</span>
      </button>
    </tohfa-fin-header>
    <p class="caption fin-note">{{ t('wiringFinance.flow.lastUpdated', { when: dash }) }}</p>

    @if (failure(); as err) {
      <tohfa-pr-gate class="fin-block" [ready]="false" [error]="err" (retry)="load()"></tohfa-pr-gate>
    }
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <p class="ck-note">{{ t('finance.web.overview.noProfit') }}</p>

    <div class="grid-2">
      <section class="card">
        <h2 class="section-title">{{ t('finance.web.overview.daily') }}</h2>
        <tohfa-fin-rows [rows]="daily"></tohfa-fin-rows>
      </section>
      <section class="card">
        <h2 class="section-title">{{ t('finance.web.overview.paymentStatus') }}</h2>
        <tohfa-fin-rows [rows]="paymentStatus()"></tohfa-fin-rows>
      </section>
      <section class="card">
        <h2 class="section-title">{{ t('finance.web.overview.byWarehouse') }}</h2>
        @if (byWarehouse().length > 0) {
          <tohfa-fin-rows [rows]="byWarehouse()"></tohfa-fin-rows>
        } @else {
          <p class="caption">{{ store.warehouses.loading() ? t('async.loading') : t('wiringFinance.warehouses.empty') }}</p>
        }
      </section>
      <section class="card">
        <h2 class="section-title">{{ t('finance.web.overview.recent') }}</h2>
        @for (row of recentRows(); track row.id) {
          <div class="ck-row">
            <span class="ck-row-main">
              <span class="name">{{ row.title }}</span>
              <span class="caption">{{ row.lines[0] }}</span>
            </span>
            <tohfa-fin-badge [label]="row.status ?? dash" [tone]="row.tone ?? 'muted'"></tohfa-fin-badge>
          </div>
        } @empty {
          <p class="caption">{{ recent.loading() ? t('async.loading') : t('wiringFinance.flow.recentEmpty') }}</p>
        }
      </section>
    </div>

    <h2 class="section-title">{{ t('finance.web.overview.goTo') }}</h2>
    <div class="fin-tiles">
      @for (tile of tiles(); track tile.view) {
        <button type="button" class="fin-tile" [attr.data-testid]="'finance.goTo.' + tile.view" [disabled]="!tile.open" (click)="go(tile.view)">
          <span class="material-symbols-outlined" aria-hidden="true">{{ tile.icon }}</span>
          <span>{{ t(tile.label) }}</span>
        </button>
      }
    </div>

    @if (picking()) {
      <tohfa-produce-modal [title]="t('finance.web.overview.filterTitle')" (closed)="picking.set(false)">
        <p class="caption">{{ t('finance.web.overview.filterBody') }}</p>
        <div class="chips">
          @for (key of rangeKeys; track key) {
            <button type="button" class="chip" [class.selected]="range() === key" [attr.aria-pressed]="range() === key" [attr.data-testid]="'finance.range.' + key" (click)="pick(key)">
              {{ t(key === 'last7' ? 'wiringFinance.flow.range.last7' : 'wiringFinance.flow.range.last30') }}
            </button>
          }
          <button type="button" class="chip" disabled>{{ t('finance.web.overview.quarter') }}</button>
          <button type="button" class="chip" disabled>{{ t('finance.web.overview.year') }}</button>
        </div>
        <p class="caption">{{ t('wiringFinance.flow.rangeUnavailable') }}</p>
      </tohfa-produce-modal>
    }
  `,
})
export class FinanceOverviewComponent {
  private readonly api = inject(FinanceService);
  private readonly nav = inject(FinanceNav);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly dash = NO_VALUE;
  readonly rangeKeys = ['last7', 'last30'] as const;

  readonly range = signal<RangeKey>('last30');
  readonly picking = signal(false);
  readonly rangeLabel = computed(() => ft(`wiringFinance.flow.range.${this.range()}`));

  private readonly revenue = new Resource<FinanceReportDto>();
  private readonly expenses = new Resource<FinanceReportDto>();
  private readonly dues = new Resource<PayoutDuesDto>();
  readonly recent = new Resource<RevenueListDto>();

  readonly failure = computed(() => this.revenue.error() ?? this.expenses.error() ?? this.dues.error() ?? this.recent.error());
  readonly kpis = computed(() => overviewKpis({ revenue: this.revenue.data(), expenses: this.expenses.data(), dues: this.dues.data() }));

  /** No report splits revenue, purchase and expense by day in one figure, so mobile dashes all three. */
  readonly daily = [
    { id: 'dailyRevenue', label: ft('finance.web.overview.revenue'), value: NO_VALUE },
    { id: 'dailyPurchase', label: ft('finance.web.overview.purchase'), value: NO_VALUE },
    { id: 'dailyExpense', label: ft('finance.web.overview.expense'), value: NO_VALUE },
  ];
  readonly paymentStatus = computed(() => [
    { id: 'collected', label: ft('finance.web.overview.collected'), value: countText(this.revenue.data()?.summary.count) },
    { id: 'pendingPayments', label: ft('finance.web.overview.pending'), value: NO_VALUE },
    { id: 'failedPayments', label: ft('finance.web.overview.failed'), value: NO_VALUE },
  ]);
  readonly byWarehouse = computed(() => (this.store.warehouses.data() ?? []).map((w) => ({ id: w.id, label: w.name, value: NO_VALUE })));
  readonly recentRows = computed<FinanceRecord[]>(() =>
    (this.recent.data()?.items ?? []).map((item) => ({
      id: item.orderId,
      title: ft('wiringFinance.flow.txTitle', { number: NO_VALUE, channel: item.channel }),
      status: item.paymentStatus,
      tone: item.paymentStatus === 'PAID' ? 'ok' : item.paymentStatus === 'FAILED' ? 'err' : 'warn',
      lines: [ft('wiringFinance.flow.txSubtext', { amount: moneyText(item.totalAmount), method: item.paymentMethod, date: dayOnly(item.completedAt) })],
    })),
  );

  readonly tiles = computed(() =>
    TILES.filter((tile) => tile.view !== 'payment-methods' || this.store.can(PERM.paymentMethods)).map((tile) => ({
      ...tile,
      open: tile.view === 'purchases' ? canOpenPurchases(this.store.can) : canOpen(tile.view, this.store.can),
    })),
  );

  constructor() {
    this.store.loadWarehouses();
    effect(
      () => {
        this.range();
        untracked(() => this.load());
      },
      { allowSignalWrites: true },
    );
  }

  /** Each figure asks only for what the caller may read; the rest stays a dash. */
  load(): void {
    const range = lastDays(todayInIndia(), RANGES[this.range()]);
    const key = `${range.from}:${range.to}`;
    if (this.store.can(PERM.revenue)) {
      this.revenue.load(key, () => this.api.revenueReport(range));
      this.recent.load(key, () => this.api.revenue({ ...range, limit: RECENT }));
    }
    if (this.store.can(PERM.expenses)) this.expenses.load(key, () => this.api.expenseReport(range));
    if (this.store.can(PERM.dues)) this.dues.load('dues', () => this.api.payoutDues(1));
  }

  pick(key: RangeKey): void {
    this.range.set(key);
    this.picking.set(false);
  }

  go(view: FinanceView | 'purchases'): void {
    if (view === 'purchases') this.nav.purchases();
    else this.nav.go({ view });
  }
}
