/**
 * Accounts & Finance host (`/payouts?tab=...`): the Super Admin mobile FinanceManagementFlow (origin/Dev). It picks the
 * view, refuses one the caller holds no docs/rbac.json code for (nothing is requested then), and draws the dialogs.
 */
import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, type Type } from '@angular/core';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { ProduceModalComponent } from '../produce/produce-modal.component';
import { FinanceBatchComponent, FinanceBatchPayoutComponent } from './finance-batch.component';
import { FinanceBatchesComponent } from './finance-batches.component';
import { FinanceBusinessComponent } from './finance-business.component';
import { FinanceDailyCashComponent } from './finance-daily-cash.component';
import { FinanceDuesComponent } from './finance-dues.component';
import { FinanceExpenseDetailComponent, FinanceVoucherComponent } from './finance-expense-detail.component';
import { FinanceExpenseFormComponent } from './finance-expense-form.component';
import { FinanceExpenseCategoriesComponent, FinanceExpensesComponent } from './finance-expenses.component';
import { FinanceHistoryComponent } from './finance-history.component';
import { FinanceInvoiceComponent, FinanceInvoicesComponent } from './finance-invoices.component';
import { FinanceOverviewComponent } from './finance-overview.component';
import { FIN_STYLES, FinanceDeniedComponent } from './finance-parts.component';
import { FinancePaymentMethodsComponent } from './finance-payment-methods.component';
import { FinancePayoutProcessingComponent } from './finance-payout-processing.component';
import { FinancePayoutComponent } from './finance-payout.component';
import { FinancePayoutsComponent } from './finance-payouts.component';
import { FinanceProfitLossComponent } from './finance-profit-loss.component';
import { FinanceReportsExportComponent } from './finance-reports-export.component';
import { FinanceReturnComponent, FinanceReturnsComponent } from './finance-returns.component';
import { FinanceSaleComponent, FinanceSalesComponent } from './finance-sales.component';
import { canOpen, type FinanceView } from './finance-views.logic';
import { FinanceVouchersComponent } from './finance-vouchers.component';
import { FinanceWalletAttentionComponent, FinanceWalletHistoryComponent } from './finance-wallet-records.component';
import { FinanceWalletComponent } from './finance-wallet.component';
import { FinanceNav } from './finance.nav';
import { FinanceStore } from './finance.store';

const VIEWS: Readonly<Record<FinanceView, Type<unknown>>> = {
  overview: FinanceOverviewComponent,
  business: FinanceBusinessComponent,
  'profit-loss': FinanceProfitLossComponent,
  'sales-income': FinanceSalesComponent,
  sale: FinanceSaleComponent,
  expenses: FinanceExpensesComponent,
  'expense-new': FinanceExpenseFormComponent,
  expense: FinanceExpenseDetailComponent,
  vouchers: FinanceVouchersComponent,
  voucher: FinanceVoucherComponent,
  'expense-categories': FinanceExpenseCategoriesComponent,
  dues: FinanceDuesComponent,
  wallet: FinanceWalletComponent,
  'wallet-history': FinanceWalletHistoryComponent,
  'wallet-attention': FinanceWalletAttentionComponent,
  'daily-cash': FinanceDailyCashComponent,
  invoices: FinanceInvoicesComponent,
  invoice: FinanceInvoiceComponent,
  returns: FinanceReturnsComponent,
  return: FinanceReturnComponent,
  payouts: FinancePayoutsComponent,
  payout: FinancePayoutComponent,
  'payout-processing': FinancePayoutProcessingComponent,
  batches: FinanceBatchesComponent,
  batch: FinanceBatchComponent,
  'batch-payout': FinanceBatchPayoutComponent,
  history: FinanceHistoryComponent,
  reports: FinanceReportsExportComponent,
  'payment-methods': FinancePaymentMethodsComponent,
};

@Component({
  selector: 'tohfa-finance',
  standalone: true,
  imports: [NgComponentOutlet, ProduceModalComponent],
  providers: [FinanceStore, ProduceDialogs],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    @for (screen of screens(); track screen.key) {
      <ng-container *ngComponentOutlet="screen.component"></ng-container>
    }
    @if (dialogs.dialog(); as d) {
      <tohfa-produce-modal [title]="d.title" (closed)="dialogs.dismiss()">
        @if (d.message) {
          <p class="ck-note" [class.ck-note-success]="d.tone === 'success'" [class.ck-note-error]="d.tone === 'error'">{{ d.message }}</p>
        }
        <div class="btn-row">
          @if (d.cancelLabel) {
            <button type="button" class="btn" data-testid="finance.dialog.cancel" (click)="dialogs.dismiss()">{{ d.cancelLabel }}</button>
          }
          <button type="button" class="btn btn-primary" data-autofocus data-testid="finance.dialog.confirm" (click)="dialogs.accept()">{{ d.confirmLabel }}</button>
        </div>
      </tohfa-produce-modal>
    }
  `,
})
export class FinanceComponent {
  private readonly nav = inject(FinanceNav);
  private readonly store = inject(FinanceStore);
  readonly dialogs = inject(ProduceDialogs);

  /** Keyed by the record, so a form or a detail is never reused with another record's values. */
  readonly screens = computed(() => {
    const { view, id, item } = this.nav.target();
    const component = canOpen(view, this.store.can) ? VIEWS[view] : FinanceDeniedComponent;
    return [{ key: `${view}:${id ?? ''}:${item ?? ''}`, component }];
  });
}
