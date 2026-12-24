/**
 * Customer Wallet (view `customer_wallet`) and Transaction Detail (view `wallet_txn`), aligned with
 * the screens mobile's Super Admin customer flow embeds (Dev: screens/warehouse/wallet-cashtopup/
 * CustomerWalletScreen.tsx and TopUpDetailsScreen.tsx, through WalletFlow 'CustomerWallet').
 *
 *   GET /admin/customers/{id}/wallet                        customer.wallet.view (BR-93)
 *   GET /admin/customers/{id}/wallet/transactions           customer.wallet.view (BR-93), cursor paged
 *   GET /admin/customers/{id}/wallet/transactions/{txnId}   customer.wallet.view (BR-93d)
 *
 * READ-ONLY (BR-93): no route under /admin/customers moves money and this screen has no edit,
 * set-balance or manual credit control. The only money action is "Cash Top-Up", drawn with
 * wallet.cash_topup.process, which opens the audited top-up flow. Balances are the server's
 * ledger-derived figures (BR-93e), never recomputed here.
 *
 * Mobile opens Transaction Detail from the list row it holds; the web keeps the transaction id in
 * the URL and reads the row from the single-transaction route, so a reload works.
 *
 * This is NOT features/customer-wallet (Accounts & Finance → Customer's Wallet), which is a separate
 * module still on mock data.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  type OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent } from './customers-parts.component';
import { PagedList } from './customers-paging';
import {
  CASH_TOPUP_PERMISSION,
  CUSTOMER_WALLET_PERMISSION,
  errorMessage,
  toCustomerWallet,
  toWalletTxnRow,
  walletTxnAmountText,
  walletTxnDetailRows,
  type CustomerProfileView,
  type CustomerWalletView,
  type InfoField,
  type WalletTransactionDto,
  type WalletTxnRow,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DASH, DETAIL_STRINGS, ERROR_STRINGS, TOPUP_STRINGS, WALLET_STRINGS } from './customers.strings';

type SummaryState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; wallet: CustomerWalletView };

const WALLET_STYLES = `
  .wallet-body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
    gap: var(--space-20);
    align-items: start;
  }

  .balance-banner {
    margin-top: var(--space-12);
    padding: var(--space-20);
    border-radius: var(--r-card);
    background: var(--tohfa-amber-tint);
    border: 1px solid var(--tohfa-amber-border);
    text-align: center;
  }

  .balance-amount {
    display: block;
    font-size: var(--fs-hero);
    font-weight: var(--fw-xbold);
    color: var(--tohfa-brown);
  }

  .amount-rows {
    margin: 0;
  }

  .amount-row {
    display: flex;
    justify-content: space-between;
    gap: var(--space-12);
    padding: var(--space-10) 0;
    font-size: var(--fs-cell);
  }

  .amount-row + .amount-row {
    border-top: var(--border-divider);
  }

  .amount-row dt {
    color: var(--tohfa-slate);
  }

  .amount-row dd {
    margin: 0;
    font-weight: var(--fw-semi);
  }

  .amount-row.total dd {
    font-size: var(--fs-card);
    font-weight: var(--fw-xbold);
  }

  .txn-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .txn-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-12);
    width: 100%;
    padding: var(--space-12) var(--space-4);
    border: none;
    background: none;
    font-family: var(--font);
    text-align: left;
    cursor: pointer;
    border-radius: var(--r-sm);
  }

  .txn-row:hover {
    background: var(--tohfa-page);
  }

  .txn-row:focus-visible {
    outline: none;
    box-shadow: 0 0 0 3px var(--tohfa-focus-ring);
  }

  .txn-list li + li {
    border-top: var(--border-divider);
  }

  .txn-type {
    font-size: var(--fs-cell);
    font-weight: var(--fw-semi);
  }

  .credit {
    color: var(--ok);
  }

  .debit {
    color: var(--err);
  }

  .notice {
    display: flex;
    gap: var(--space-8);
    align-items: flex-start;
    margin-top: var(--space-16);
    font-size: var(--fs-dense);
    color: var(--tohfa-slate);
    line-height: 1.5;
  }

  @media (max-width: 1000px) {
    .wallet-body {
      grid-template-columns: 1fr;
    }
  }
`;

@Component({
  selector: 'tohfa-customer-wallet',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  styles: [WALLET_STYLES],
  template: `
    <tohfa-customer-page-header [title]="s.TITLE" [subtitle]="customer?.name" icon="account_balance_wallet" backText="Back to Customer" (back)="back.emit()">
      <button *ngIf="canTopUp" type="button" class="btn btn-primary" (click)="cashTopUp.emit()">
        <span class="material-symbols-outlined" aria-hidden="true">payments</span>
        <span>{{ topUpLabel }}</span>
      </button>
    </tohfa-customer-page-header>

    <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
    <div *ngIf="canView" class="wallet-body">
      <div>
        <section class="card">
          <p class="row-title">{{ customer?.name ?? dash }}</p>
          <p class="row-meta">{{ s.CODE(customer?.code ?? dash) }}</p>
          <p *ngIf="customer" class="row-meta">{{ s.MOBILE }}: {{ customer.mobileMasked }}</p>
          <div class="balance-banner">
            <span class="balance-amount">{{ balanceLabel() }}</span>
            <span class="stat-label">{{ s.AVAILABLE }}</span>
          </div>
        </section>

        <h2 class="section-heading">{{ s.SUMMARY }}</h2>
        <ng-container [ngSwitch]="summary().kind">
          <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
          <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="summaryError()" (retry)="refresh()"></tohfa-customer-state>
          <dl *ngSwitchCase="'ready'" class="card amount-rows">
            <ng-container *ngIf="wallet() as w">
              <div class="amount-row"><dt>{{ s.TOTAL_CREDITED }}</dt><dd>{{ w.totalCreditedLabel }}</dd></div>
              <div class="amount-row"><dt>{{ s.TOTAL_USED }}</dt><dd>{{ w.totalUsedLabel }}</dd></div>
              <div class="amount-row"><dt>{{ s.STATUS_LABEL }}</dt><dd>{{ w.statusLabel }}</dd></div>
              <div class="amount-row"><dt>{{ s.TRANSACTIONS }}</dt><dd>{{ w.transactionCountText }}</dd></div>
              <div class="amount-row"><dt>{{ s.LAST_TRANSACTION }}</dt><dd>{{ w.lastTransactionLabel }}</dd></div>
              <div class="amount-row total"><dt>{{ s.CURRENT_BALANCE }}</dt><dd>{{ w.balanceLabel }}</dd></div>
            </ng-container>
          </dl>
        </ng-container>
      </div>

      <div>
        <h2 class="section-heading">{{ s.RECENT }}</h2>
        <div class="card">
          <tohfa-customer-state *ngIf="txns.loading()" kind="loading"></tohfa-customer-state>
          <tohfa-customer-state *ngIf="!txns.loading() && txns.error() !== null" kind="error" [message]="txns.error()" (retry)="refresh()"></tohfa-customer-state>
          <ng-container *ngIf="!txns.loading() && txns.error() === null">
            <tohfa-customer-state *ngIf="txns.items().length === 0" kind="empty" icon="receipt" [title]="s.NO_TRANSACTIONS"></tohfa-customer-state>
            <ul *ngIf="txns.items().length > 0" class="txn-list">
              <li *ngFor="let t of txns.items(); trackBy: trackById">
                <button type="button" class="txn-row" (click)="openTransaction.emit(t.id)">
                  <span>
                    <span class="txn-type" [class.debit]="t.debit" [class.credit]="!t.debit">{{ t.typeLabel }}</span><br />
                    <span class="row-meta">{{ t.performedLabel }}</span>
                  </span>
                  <span class="row-amount" [class.debit]="t.debit" [class.credit]="!t.debit">{{ amountText(t) }}</span>
                </button>
              </li>
            </ul>
            <div *ngIf="txns.hasMore()" class="load-more">
              <button type="button" class="btn btn-outline" [disabled]="txns.loadingMore()" (click)="txns.loadMore()">
                {{ txns.loadingMore() ? a.LOADING : d.LOAD_MORE }}
              </button>
            </div>
            <p *ngIf="txns.loadMoreError() !== null" class="inline-error" role="alert">{{ txns.loadMoreError() }}</p>
          </ng-container>
        </div>
        <p class="notice">
          <span class="material-symbols-outlined" aria-hidden="true">lock</span>
          <span>{{ s.READ_ONLY_NOTE }}</span>
        </p>
      </div>
    </div>
  `,
})
export class CustomerWalletComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly rbac = inject(RbacService);
  readonly canView = this.rbac.can(CUSTOMER_WALLET_PERMISSION);
  readonly canTopUp = this.rbac.can(CASH_TOPUP_PERMISSION);

  @Input({ required: true }) customerId = '';
  /** The loaded profile, for the header; null while it loads or when it failed. */
  @Input() customer: CustomerProfileView | null = null;
  @Output() readonly back = new EventEmitter<void>();
  @Output() readonly cashTopUp = new EventEmitter<void>();
  @Output() readonly openTransaction = new EventEmitter<string>();

  readonly s = WALLET_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly dash = DASH;
  readonly topUpLabel = TOPUP_STRINGS.TITLE;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly summary = signal<SummaryState>({ kind: 'loading' });

  readonly txns = new PagedList<WalletTransactionDto, WalletTxnRow>(
    (cursor) => this.customers.walletTransactions(this.customerId, { cursor }),
    (dto) => toWalletTxnRow(dto, new Date()),
    (r) => r.id,
    inject(DestroyRef),
  );

  ngOnInit(): void {
    if (this.canView) this.refresh();
  }

  refresh(): void {
    this.summary.set({ kind: 'loading' });
    this.customers
      .wallet(this.customerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => this.summary.set({ kind: 'ready', wallet: toCustomerWallet(dto, new Date()) }),
        error: (err: unknown) => this.summary.set({ kind: 'error', message: errorMessage(err) }),
      });
    this.txns.load();
  }

  wallet(): CustomerWalletView | null {
    const st = this.summary();
    return st.kind === 'ready' ? st.wallet : null;
  }

  balanceLabel(): string {
    return this.wallet()?.balanceLabel ?? DASH;
  }

  summaryError(): string {
    const st = this.summary();
    return st.kind === 'error' ? st.message : '';
  }

  amountText = walletTxnAmountText;

  trackById(_: number, r: WalletTxnRow): string {
    return r.id;
  }
}

type TxnState = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; rows: InfoField[][] };

@Component({
  selector: 'tohfa-customer-wallet-txn',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent, InfoGridComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  template: `
    <tohfa-customer-page-header [title]="s.DETAIL_TITLE" [subtitle]="customerName" icon="receipt" backText="Back to Wallet" (back)="back.emit()"></tohfa-customer-page-header>
    <div class="content-narrow">
      <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
      <ng-container *ngIf="canView" [ngSwitch]="state().kind">
        <tohfa-customer-state *ngSwitchCase="'loading'" kind="loading"></tohfa-customer-state>
        <tohfa-customer-state *ngSwitchCase="'error'" kind="error" [message]="errorText()" (retry)="load()"></tohfa-customer-state>
        <tohfa-info-grid *ngSwitchCase="'ready'" [rows]="rows()"></tohfa-info-grid>
      </ng-container>
    </div>
  `,
})
export class CustomerWalletTxnComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);
  readonly canView = inject(RbacService).can(CUSTOMER_WALLET_PERMISSION);

  @Input({ required: true }) customerId = '';
  @Input({ required: true }) txnId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();

  readonly s = WALLET_STRINGS;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly state = signal<TxnState>({ kind: 'loading' });

  ngOnInit(): void {
    if (this.canView) this.load();
  }

  load(): void {
    this.state.set({ kind: 'loading' });
    this.customers
      .walletTransaction(this.customerId, this.txnId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (dto) => this.state.set({ kind: 'ready', rows: walletTxnDetailRows(toWalletTxnRow(dto, new Date())) }),
        error: (err: unknown) => this.state.set({ kind: 'error', message: errorMessage(err) }),
      });
  }

  rows(): InfoField[][] {
    const st = this.state();
    return st.kind === 'ready' ? st.rows : [];
  }

  errorText(): string {
    const st = this.state();
    return st.kind === 'error' ? st.message : '';
  }
}
