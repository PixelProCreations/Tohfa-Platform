/**
 * Finance & Business (mobile FinanceBusinessOverviewScreen): six figures, quick access and the payout waiting for a
 * Super Admin, which can be approved here (BR-31). Reject stays disabled, as on mobile, whose host owns no rejection
 * on this screen; a payout is rejected from its own detail.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { writeFingerprint } from './finance-api.logic';
import { lastDays, todayInIndia } from './finance-dates.logic';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { approveBody, isReleased } from './finance-payouts.logic';
import { businessKpis } from './finance-reports.logic';
import { PERM, canOpen, canOpenPurchases, type FinanceView } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { FinanceReportDto, FinanceSummaryDto, PayoutDuesDto, PayoutListDto } from './finance.types';

const DAYS = 30;

@Component({
  selector: 'tohfa-fin-business',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('saFinance.title')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>

    <h2 class="section-title">{{ t('saFinance.quick.heading') }}</h2>
    <div class="fin-tiles">
      @for (tile of quick; track tile.label) {
        <button type="button" class="fin-tile" [disabled]="!opens(tile.view)" (click)="go(tile.view)">
          <span class="material-symbols-outlined" aria-hidden="true">{{ tile.icon }}</span>
          <span>{{ t(tile.label) }}</span>
        </button>
      }
    </div>

    <section class="card" data-testid="finance.awaiting">
      <div class="row-between">
        <h2 class="name">{{ title() }}</h2>
        <span class="badge badge-info">{{ t('saFinance.payout.badge') }}</span>
      </div>
      <p class="caption">{{ t('saFinance.payout.subtitle', { amount: amount() }) }}</p>
      <div class="btn-row">
        <button type="button" class="btn btn-primary" data-testid="finance.approve" [disabled]="!canApprove() || store.approval.pending()" (click)="approve()">
          {{ store.approval.pending() ? t('saFinance.approve.pending') : t('saFinance.approve.confirm') }}
        </button>
        <button type="button" class="btn" disabled data-testid="finance.reject">{{ t('saFinance.reject.confirm') }}</button>
      </div>
      @if (error(); as message) {
        <p class="error-text" role="alert" data-testid="finance.approve.error">{{ message }}</p>
      }
    </section>
  `,
})
export class FinanceBusinessComponent {
  private readonly api = inject(FinanceService);
  private readonly nav = inject(FinanceNav);
  private readonly dialogs = inject(ProduceDialogs);
  readonly store = inject(FinanceStore);
  readonly t = ft;

  readonly quick = [
    { view: 'payout-processing', icon: 'payments', label: 'saFinance.quick.payouts' },
    { view: 'dues', icon: 'assignment', label: 'saFinance.quick.purchases' },
    { view: 'purchases', icon: 'shopping_cart', label: 'saFinance.quick.sales' },
    { view: 'overview', icon: 'warehouse', label: 'saFinance.quick.finance' },
    { view: 'wallet', icon: 'account_balance_wallet', label: 'saFinance.quick.wallet' },
    { view: 'reports-hub', icon: 'pie_chart', label: 'saFinance.quick.reports' },
  ] as const;

  private readonly revenue = new Resource<FinanceReportDto>();
  private readonly expenses = new Resource<FinanceReportDto>();
  private readonly dues = new Resource<PayoutDuesDto>();
  private readonly summary = new Resource<FinanceSummaryDto>();
  private readonly awaiting = new Resource<PayoutListDto>();

  readonly kpis = computed(() => businessKpis({ revenue: this.revenue.data(), expenses: this.expenses.data(), dues: this.dues.data(), summary: this.summary.data() }));
  private readonly payout = computed(() => this.awaiting.data()?.items[0]);
  readonly title = computed(() => ft('saFinance.payout.title', { number: this.payout()?.payoutNumber ?? NO_VALUE, farmer: this.payout()?.farmerName ?? NO_VALUE }));
  readonly amount = computed(() => moneyText(this.payout()?.amount));
  readonly canApprove = computed(() => this.payout() !== undefined && this.store.can(PERM.approve));
  readonly error = computed(() => {
    const err = this.store.approval.error() ?? this.awaiting.error();
    return err === null || err === undefined ? null : produceErrorText(err);
  });

  constructor() {
    const range = lastDays(todayInIndia(), DAYS);
    if (this.store.can(PERM.revenue)) this.revenue.load('revenue', () => this.api.revenueReport(range));
    if (this.store.can(PERM.expenses)) this.expenses.load('expenses', () => this.api.expenseReport(range));
    if (this.store.can(PERM.dues)) this.dues.load('dues', () => this.api.payoutDues(1));
    if (this.store.can(PERM.summary)) this.summary.load('summary', () => this.api.summary(range));
    if (this.store.can(PERM.payouts)) this.awaiting.load('awaiting', () => this.api.payouts({ status: 'PENDING_APPROVAL', limit: 1 }));
  }

  opens(view: (typeof this.quick)[number]['view']): boolean {
    if (view === 'reports-hub') return true;
    return view === 'purchases' ? canOpenPurchases(this.store.can) : canOpen(view, this.store.can);
  }

  go(view: FinanceView | 'purchases' | 'reports-hub'): void {
    if (view === 'purchases') this.nav.purchases();
    else if (view === 'reports-hub') this.nav.reportsHub();
    else this.nav.go({ view, ...(view === 'payout-processing' ? { from: 'business' as const } : {}) });
  }

  approve(): void {
    const payout = this.payout();
    if (payout === undefined || !this.canApprove()) return;
    this.dialogs.confirm({
      title: ft('saFinance.approve.title'),
      message: ft('saFinance.approve.body', { title: this.title(), amount: this.amount() }),
      confirmLabel: ft('saFinance.approve.confirm'),
      onConfirm: () => void this.send(payout.id),
    });
  }

  /** Mobile asks for no note, so the body is empty. Only the answer says whether the money is released. */
  private async send(id: string): Promise<void> {
    const body = approveBody('');
    if (body === null || this.store.approval.pending()) return;
    const sent = await this.store.approval.run(writeFingerprint('approve', id, body), (key) => this.api.approvePayout(id, body, key));
    if (!sent.ok) return;
    this.store.approval.finish();
    const amount = moneyText(sent.value.amount);
    const released = isReleased(sent.value.status);
    this.dialogs.notice(
      ft(released ? 'saFinance.approve.done.title' : 'saFinance.approve.recorded.title'),
      ft(released ? 'saFinance.approve.done.body' : 'saFinance.approve.recorded.body', { amount }),
      'success',
    );
    this.awaiting.reload();
  }
}
