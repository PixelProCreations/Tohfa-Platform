/**
 * Accounts & Finance → Customer Wallet for one customer (design 65.png, SA-M11-S03a).
 *
 * Opened from the transaction list's eye icon (66.png). "Cash Top-Up" goes to the existing cash
 * top-up screen; "Deduct Money" to 63.png. Returning from a deduction (`?deducted=<txnId>`) shows a
 * success banner over the new balance and the new row. Data: CustomerWalletService (MOCK DATA).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  ENTRY_ICON,
  STATUS_BADGE,
  formatEntryDateTime,
  formatRupees,
  formatSignedRupees,
  type CustomerWallet,
  type WalletEntryKind,
  type WalletTxnStatus,
} from './customer-wallet.logic';
import { CustomerWalletService } from './customer-wallet.service';
import { WALLET_STRINGS as S } from './customer-wallet.strings';
import { WALLET_SHARED_STYLES } from './customer-wallet.styles';

@Component({
  selector: 'tohfa-customer-wallet-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WALLET_SHARED_STYLES,
    `
      .back {
        display: inline-flex;
        align-items: center;
        gap: var(--space-4);
        align-self: flex-start;
        font-size: var(--fs-dense);
      }
      .top {
        display: grid;
        grid-template-columns: 1fr 1.15fr 0.7fr;
        gap: var(--space-14);
        align-items: stretch;
      }
      .who-card {
        display: flex;
        align-items: center;
      }
      .balance-tile {
        display: flex;
        align-items: center;
        gap: var(--space-16);
        padding: var(--space-18) var(--space-24);
        border-radius: var(--r-card);
        background: linear-gradient(135deg, var(--tohfa-amber) 0%, var(--tohfa-amber-active) 100%);
        color: var(--tohfa-neutral-white);
      }
      .balance-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-12);
        border-radius: var(--r-md);
        background: var(--tohfa-amber-hover);
      }
      .balance-chip .icon {
        font-size: var(--icon-nav);
      }
      .balance-value {
        display: block;
        font-size: var(--fs-kpi);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .balance-label {
        display: block;
        font-size: var(--fs-badge);
        font-weight: var(--fw-xbold);
        text-transform: uppercase;
      }
      .actions {
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
      }
      .actions .tohfa-btn {
        flex: 1;
        width: 100%;
      }
      .btn-outline {
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        border: 1px solid var(--tohfa-amber);
        padding: var(--space-10) var(--space-16);
        font-size: var(--fs-cell);
      }
      .btn-outline:hover {
        background: var(--tohfa-amber-tint);
      }

      .bottom {
        display: grid;
        grid-template-columns: 0.75fr 1.6fr;
        gap: var(--space-14);
        align-items: start;
      }
      .sum-row {
        display: flex;
        justify-content: space-between;
        padding: var(--space-14) 0;
        border-bottom: var(--border-divider);
        font-size: var(--fs-cell);
      }
      .sum-row strong {
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .sum-current {
        display: flex;
        justify-content: space-between;
        margin-top: var(--space-14);
        padding: var(--space-14) var(--space-12);
        border-radius: var(--r-md);
        background: var(--ok-bg);
        color: var(--ok);
        font-weight: var(--fw-xbold);
      }
      .sum-current strong {
        font-size: var(--fs-card);
      }
      .recent {
        padding: 0;
        overflow: hidden;
      }
      .recent .card-title {
        margin: 0;
        padding: var(--space-18);
      }
      .kind {
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
        font-weight: var(--fw-xbold);
      }
      .kind .icon {
        font-size: var(--icon-row-action);
      }
      .kind-credit .icon {
        color: var(--ok);
      }
      .kind-debit .icon {
        color: var(--err);
      }
      .when {
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .ref {
        display: block;
        font-weight: var(--fw-bold);
      }
      .ref-details {
        display: block;
        font-size: var(--fs-badge-s);
        color: var(--tohfa-muted);
      }

      @media (max-width: 1100px) {
        .top,
        .bottom {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
  template: `
    <a class="back" routerLink="/wallet/customers">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>{{ S.BACK_TO_LIST }}
    </a>
    <header class="page-head">
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">account_balance_wallet</span>
      </span>
      <div>
        <h1 class="page-title">{{ S.WALLET_TITLE }}</h1>
        <p class="page-subtitle">{{ S.WALLET_SUBTITLE }}</p>
      </div>
    </header>

    <p class="tohfa-banner tohfa-banner-success banner-row" *ngIf="notice() as n" role="status">
      <span>{{ n }}</span>
      <button type="button" class="banner-close" [attr.aria-label]="S.DISMISS" (click)="notice.set(null)">
        <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
      </button>
    </p>

    <ng-container *ngIf="wallet() as w">
      <section class="top">
        <div class="card who-card">
          <div class="who">
            <span class="avatar" aria-hidden="true"><span class="material-symbols-outlined icon">person</span></span>
            <div>
              <p class="who-name">{{ w.name }}</p>
              <p class="who-meta">{{ S.customerId(w.code) }}</p>
              <p class="who-meta">{{ w.maskedMobile }}</p>
            </div>
          </div>
        </div>

        <div class="balance-tile">
          <span class="balance-chip" aria-hidden="true"><span class="material-symbols-outlined icon">account_balance_wallet</span></span>
          <span>
            <span class="balance-value">{{ fixed(w.balancePaise) }}</span>
            <span class="balance-label">{{ S.AVAILABLE_BALANCE }}</span>
          </span>
        </div>

        <div class="actions">
          <a *ngIf="canTopUp" class="tohfa-btn tohfa-btn-primary" routerLink="/wallet/cash-topup">
            <span class="material-symbols-outlined icon" aria-hidden="true">payments</span>{{ S.CASH_TOPUP }}
          </a>
          <a *ngIf="canDeduct" class="tohfa-btn btn-outline" [routerLink]="['/wallet/customers', w.customerId, 'deduct']">
            <span class="material-symbols-outlined icon" aria-hidden="true">do_not_disturb_on</span>{{ S.DEDUCT_MONEY }}
          </a>
        </div>
      </section>

      <section class="bottom">
        <div class="card">
          <h2 class="card-title">{{ S.SUMMARY_TITLE }}</h2>
          <div class="sum-row"><span>{{ S.TOTAL_CREDITED }}</span><strong>{{ compact(w.totalCreditedPaise) }}</strong></div>
          <div class="sum-row"><span>{{ S.TOTAL_USED }}</span><strong>{{ compact(w.totalUsedPaise) }}</strong></div>
          <div class="sum-current"><span>{{ S.CURRENT_BALANCE }}</span><strong>{{ compact(w.balancePaise) }}</strong></div>
        </div>

        <div class="card recent">
          <h2 class="card-title">{{ S.RECENT_TITLE }}</h2>
          <tohfa-data-table [columns]="columns" [rows]="entries()" [headerTint]="true" [total]="entries().length" [pageSize]="pageSize" [emptyMessage]="S.RECENT_EMPTY">
            <ng-template tohfaCell="kind" let-row>
              <span class="kind" [ngClass]="tone(row.amountPaise) === 'debit' ? 'kind-debit' : 'kind-credit'">
                <span class="material-symbols-outlined icon" aria-hidden="true">{{ kindIcon(row.kind) }}</span>{{ kindLabel(row.kind) }}
              </span>
            </ng-template>
            <ng-template tohfaCell="at" let-row><span class="when">{{ when(row.at) }}</span></ng-template>
            <ng-template tohfaCell="reference" let-row>
              <span class="ref">{{ row.reference }}</span>
              <span class="ref-details">{{ row.details }}</span>
            </ng-template>
            <ng-template tohfaCell="amountPaise" let-row>
              <span [ngClass]="tone(row.amountPaise)">{{ signed(row.amountPaise) }}</span>
            </ng-template>
            <ng-template tohfaCell="status" let-row>
              <span class="tohfa-badge tohfa-badge-sm" [ngClass]="statusBadge(row.status)">{{ statusLabel(row.status) }}</span>
            </ng-template>
          </tohfa-data-table>
        </div>
      </section>
    </ng-container>
  `,
})
export class CustomerWalletDetailComponent implements OnInit {
  private readonly service = inject(CustomerWalletService);
  private readonly rbac = inject(RbacService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  /** Every recent entry on one page (the design shows eight with no pager). */
  readonly pageSize = 50;

  // UI gating only; the API re-checks both codes.
  readonly canDeduct = this.rbac.canMutate('wallet.manual_credit_debit');
  readonly canTopUp = this.rbac.canMutate('wallet.cash_topup.process');

  readonly wallet = signal<CustomerWallet | null>(null);
  readonly notice = signal<string | null>(null);
  private readonly today = this.service.today();

  readonly entries = computed<Row[]>(() => this.wallet()?.entries ?? []);

  readonly columns: readonly Column[] = [
    { key: 'kind', header: S.COL_TRANSACTION },
    { key: 'at', header: S.COL_DATE },
    { key: 'reference', header: S.COL_REFERENCE },
    { key: 'amountPaise', header: S.COL_AMOUNT },
    { key: 'status', header: S.COL_STATUS },
  ];

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.service
        .wallet(params.get('id') ?? '')
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((w) => {
          this.wallet.set(w);
          const deducted = this.route.snapshot.queryParamMap.get('deducted');
          const amount = w.entries[0]?.amountPaise;
          if (deducted !== null && amount !== undefined) {
            this.notice.set(S.deducted(formatRupees(-amount), formatRupees(w.balancePaise)));
            void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
          }
        });
    });
  }

  fixed(paise: number): string {
    return formatRupees(paise);
  }

  compact(paise: number): string {
    return formatRupees(paise, 'compact');
  }

  private num(value: unknown): number {
    return typeof value === 'number' ? value : 0;
  }

  signed(value: unknown): string {
    return formatSignedRupees(this.num(value), 'compact');
  }

  tone(value: unknown): string {
    const n = this.num(value);
    return n > 0 ? 'credit' : n < 0 ? 'debit' : 'zero';
  }

  when(value: unknown): string {
    return formatEntryDateTime(typeof value === 'string' ? value : '', this.today, { today: S.TODAY, yesterday: S.YESTERDAY });
  }

  kindIcon(kind: unknown): string {
    return ENTRY_ICON[kind as WalletEntryKind] ?? ENTRY_ICON.DEBIT;
  }

  kindLabel(kind: unknown): string {
    return S.ENTRY[kind as WalletEntryKind] ?? '';
  }

  statusBadge(s: unknown): string {
    return STATUS_BADGE[s as WalletTxnStatus] ?? STATUS_BADGE.PENDING;
  }

  statusLabel(s: unknown): string {
    return S.STATUS[s as WalletTxnStatus] ?? '';
  }
}
