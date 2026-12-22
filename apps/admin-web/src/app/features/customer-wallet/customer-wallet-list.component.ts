/**
 * Accounts & Finance → Customer's Wallet, transaction list (design 66.png, SA-M11-S03).
 *
 * Data comes from CustomerWalletService, which serves MOCK DATA today (see its header for the real
 * endpoints and spec gaps). Search and the filter panel are convenience only: what a role may see is
 * decided server-side (BR-91 / BR-93 scope).
 *
 * Behaviour: search applies as you type; the filter button opens a panel with type and status
 * selects; the eye icon opens the customer's wallet (65.png); the kebab offers the wallet, a cash
 * top-up and a deduction (the last two only when the role may perform them).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, HostListener, computed, inject, signal, type OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { DataTableCellDirective, DataTableComponent, type Column, type Row } from '../../shared/data-table/data-table.component';
import {
  EMPTY_TXN_FILTER,
  STATUS_BADGE,
  STATUS_ICON,
  TXN_STATUSES,
  TXN_TYPES,
  TYPE_BADGE,
  TYPE_ICON,
  formatListDateTime,
  formatRupees,
  formatSignedRupees,
  type TxnFilter,
  type WalletKpis,
  type WalletTxnRow,
  type WalletTxnStatus,
  type WalletTxnType,
} from './customer-wallet.logic';
import { CustomerWalletService } from './customer-wallet.service';
import { WALLET_STRINGS as S } from './customer-wallet.strings';
import { WALLET_SHARED_STYLES } from './customer-wallet.styles';

/** Rows per page (the design shows ten). */
const PAGE_SIZE = 10;

interface Kpi {
  icon: string;
  label: string;
  value: string;
  tone: 'amber' | 'ok' | 'info' | 'err';
}

@Component({
  selector: 'tohfa-customer-wallet-list',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WALLET_SHARED_STYLES,
    `
      .kpis {
        display: grid;
        grid-template-columns: var(--layout-kpi-cols);
        gap: var(--space-12);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .kpi {
        gap: var(--space-8);
      }
      .kpi-label {
        display: flex;
        align-items: center;
        gap: var(--space-6);
        font-size: var(--fs-badge-s);
        font-weight: var(--fw-xbold);
        text-transform: uppercase;
        color: var(--tohfa-brown);
      }
      .kpi-label .icon {
        font-size: var(--icon-row-action);
      }
      .kpi-value {
        font-size: var(--fs-page);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .tone-amber {
        color: var(--tohfa-amber);
      }
      .tone-ok {
        color: var(--ok);
      }
      .tone-info {
        color: var(--info);
      }
      .tone-err {
        color: var(--err);
      }

      .toolbar {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .search {
        position: relative;
        display: flex;
        align-items: center;
        flex: 1 1 auto;
      }
      .search .icon {
        position: absolute;
        left: var(--space-12);
        color: var(--tohfa-muted);
        pointer-events: none;
      }
      .search .tohfa-input {
        min-height: var(--tohfa-min-touch-target);
        padding-left: var(--space-32);
        border-radius: var(--tohfa-radius-input);
        font-size: var(--fs-dense);
      }
      .filter-wrap {
        position: relative;
      }
      .filter-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        padding: 0;
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
      }
      .filter-btn:hover,
      .filter-btn.on {
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .filter-panel {
        position: absolute;
        top: calc(100% + var(--space-6));
        right: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        gap: var(--space-10);
        min-width: calc(var(--space-32) * 7);
        padding: var(--space-14);
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        box-shadow: var(--shadow-dialog);
      }
      .filter-panel label {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        font-size: var(--fs-badge);
        font-weight: var(--fw-bold);
        color: var(--tohfa-slate);
      }
      .clear-btn {
        align-self: flex-start;
        padding: var(--space-6) var(--space-12);
        border: var(--border-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-size: var(--fs-dense);
      }
      .clear-btn:hover {
        background: var(--tohfa-page);
      }
      .count {
        flex: none;
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-brown);
      }

      .tid {
        font-weight: var(--fw-xbold);
      }
      .cust-name {
        display: block;
        font-weight: var(--fw-bold);
      }
      .cust-code {
        display: block;
        font-size: var(--fs-badge-s);
        color: var(--tohfa-muted);
      }
      .bal {
        font-weight: var(--fw-bold);
      }
      .when {
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
      }
      .actions {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--space-8);
      }
      .eye {
        display: inline-flex;
        color: var(--tohfa-amber);
      }
      .eye .icon {
        font-size: var(--icon-btn);
      }
      .kebab {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4);
        border: none;
        border-radius: var(--r-xs);
        background: transparent;
        color: var(--tohfa-slate);
      }
      .kebab:hover {
        background: var(--tohfa-page);
      }
      .kebab .icon {
        font-size: var(--icon-row-action);
      }
      .menu {
        position: absolute;
        top: 100%;
        right: 0;
        z-index: 5;
        display: flex;
        flex-direction: column;
        min-width: calc(var(--space-32) * 5);
        padding: var(--space-4) 0;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-md);
        box-shadow: var(--shadow-dialog);
      }
      .menu a {
        padding: var(--space-8) var(--space-12);
        color: var(--tohfa-ink);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
      }
      .menu a:hover {
        background: var(--tohfa-page);
        text-decoration: none;
      }

      @media (max-width: 1100px) {
        .kpis {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <span class="tohfa-kpi-chip head-chip" aria-hidden="true">
        <span class="material-symbols-outlined icon">account_balance_wallet</span>
      </span>
      <div>
        <h1 class="page-title">{{ S.LIST_TITLE }}</h1>
        <p class="page-subtitle">{{ S.LIST_SUBTITLE }}</p>
      </div>
      <a class="tohfa-btn tohfa-btn-secondary" style="margin-left: auto; text-decoration: none;" routerLink="/payouts">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back to Accounts &amp; Finance
      </a>
    </header>

    <ul class="kpis" [attr.aria-label]="S.KPI_REGION">
      <li class="tohfa-kpi-card kpi" *ngFor="let k of kpiTiles()">
        <span class="kpi-label">
          <span class="material-symbols-outlined icon" [ngClass]="'tone-' + k.tone" aria-hidden="true">{{ k.icon }}</span>{{ k.label }}
        </span>
        <span class="kpi-value">{{ k.value }}</span>
      </li>
    </ul>

    <div class="toolbar">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="wlt-search">{{ S.SEARCH_LABEL }}</label>
        <input
          id="wlt-search"
          type="search"
          class="tohfa-input"
          [placeholder]="S.SEARCH_PLACEHOLDER"
          [ngModel]="filter().query"
          (ngModelChange)="patch({ query: $event ?? '' })"
        />
      </div>
      <div class="filter-wrap">
        <button
          type="button"
          class="filter-btn"
          [class.on]="filterActive()"
          [attr.aria-label]="S.FILTER_TOGGLE"
          [attr.aria-expanded]="filterOpen()"
          [title]="S.FILTER_TOGGLE"
          (click)="toggleFilter($event)"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
        </button>
        <div class="filter-panel" *ngIf="filterOpen()" (click)="$event.stopPropagation()">
          <label>
            {{ S.FILTER_TYPE }}
            <select class="tohfa-input" [ngModel]="filter().type" (ngModelChange)="patch({ type: $event })">
              <option value="">{{ S.FILTER_ALL_TYPES }}</option>
              <option *ngFor="let t of types" [value]="t">{{ S.TYPE[t] }}</option>
            </select>
          </label>
          <label>
            {{ S.FILTER_STATUS }}
            <select class="tohfa-input" [ngModel]="filter().status" (ngModelChange)="patch({ status: $event })">
              <option value="">{{ S.FILTER_ALL_STATUSES }}</option>
              <option *ngFor="let s of statuses" [value]="s">{{ S.STATUS[s] }}</option>
            </select>
          </label>
          <button type="button" class="clear-btn" (click)="clearFilters()">{{ S.FILTER_CLEAR }}</button>
        </div>
      </div>
      <span class="count" aria-live="polite">{{ S.transactions(countLabel()) }}</span>
    </div>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [rows]="rows()"
      [total]="total()"
      [page]="page()"
      [pageSize]="pageSize"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      [footerLabel]="footer()"
      [emptyMessage]="S.EMPTY"
      (pageChange)="goToPage($event)"
    >
      <ng-template tohfaCell="id" let-row><span class="tid">{{ row.id }}</span></ng-template>
      <ng-template tohfaCell="customerName" let-row>
        <span class="cust-name">{{ row.customerName }}</span>
        <span class="cust-code">{{ row.customerCode }}</span>
      </ng-template>
      <ng-template tohfaCell="type" let-row>
        <span class="tohfa-badge tohfa-badge-sm badge-icon" [ngClass]="typeBadge(row.type)">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ typeIcon(row.type) }}</span>{{ typeLabel(row.type) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="amountPaise" let-row>
        <span [ngClass]="tone(row.amountPaise)">{{ signed(row.amountPaise) }}</span>
      </ng-template>
      <ng-template tohfaCell="balanceAfterPaise" let-row><span class="bal">{{ rupees(row.balanceAfterPaise) }}</span></ng-template>
      <ng-template tohfaCell="at" let-row><span class="when">{{ when(row.at) }}</span></ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm badge-icon" [ngClass]="statusBadge(row.status)">
          <span class="material-symbols-outlined icon" aria-hidden="true">{{ statusIcon(row.status) }}</span>{{ statusLabel(row.status) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="customerId" let-row>
        <span class="actions">
          <a class="eye" [routerLink]="['/wallet/customers', row.customerId]" [attr.aria-label]="S.viewWallet(text(row.customerName))" [title]="S.MENU_VIEW_WALLET">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>
          </a>
          <button
            type="button"
            class="kebab"
            [attr.aria-label]="S.moreActions(text(row.id))"
            [attr.aria-expanded]="menuFor() === row.id"
            (click)="toggleMenu(text(row.id), $event)"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <span class="menu" role="menu" *ngIf="menuFor() === row.id" (click)="$event.stopPropagation()">
            <a role="menuitem" [routerLink]="['/wallet/customers', row.customerId]">{{ S.MENU_VIEW_WALLET }}</a>
            <a *ngIf="canTopUp" role="menuitem" routerLink="/wallet/cash-topup">{{ S.MENU_TOPUP }}</a>
            <a *ngIf="canDeduct" role="menuitem" [routerLink]="['/wallet/customers', row.customerId, 'deduct']">{{ S.MENU_DEDUCT }}</a>
          </span>
        </span>
      </ng-template>
    </tohfa-data-table>
  `,
})
export class CustomerWalletListComponent implements OnInit {
  private readonly wallet = inject(CustomerWalletService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  readonly S = S;
  readonly types = TXN_TYPES;
  readonly statuses = TXN_STATUSES;
  readonly pageSize = PAGE_SIZE;

  // UI gating only; the API re-checks both codes.
  readonly canDeduct = this.rbac.canMutate('wallet.manual_credit_debit');
  readonly canTopUp = this.rbac.canMutate('wallet.cash_topup.process');

  readonly filter = signal<TxnFilter>(EMPTY_TXN_FILTER);
  readonly page = signal(1);
  readonly rows = signal<Row[]>([]);
  readonly total = signal(0);
  readonly kpis = signal<WalletKpis | null>(null);
  readonly filterOpen = signal(false);
  readonly menuFor = signal<string | null>(null);

  readonly filterActive = computed(() => this.filter().type !== '' || this.filter().status !== '');

  /** Unfiltered, the count is the period total from the summary (66.png "16 transactions"). */
  readonly countLabel = computed(() => {
    const f = this.filter();
    const unfiltered = f.query.trim() === '' && f.type === '' && f.status === '';
    return unfiltered ? (this.kpis()?.transactionCount ?? this.total()) : this.total();
  });

  readonly footer = computed(() => {
    const total = this.total();
    if (total <= PAGE_SIZE) return '';
    const first = (this.page() - 1) * PAGE_SIZE + 1;
    return S.showing(first, Math.min(this.page() * PAGE_SIZE, total), total);
  });

  readonly kpiTiles = computed<Kpi[]>(() => {
    const k = this.kpis();
    const money = (p: number | undefined): string => formatRupees(p ?? 0);
    return [
      { icon: 'account_balance_wallet', label: S.KPI_LIABILITY, value: money(k?.totalLiabilityPaise), tone: 'amber' },
      { icon: 'add_card', label: S.KPI_TOPUPS, value: money(k?.topUpsPaise), tone: 'ok' },
      { icon: 'download', label: S.KPI_DEBITS, value: money(k?.debitsPaise), tone: 'amber' },
      { icon: 'sync', label: S.KPI_REFUNDS, value: money(k?.refundsPaise), tone: 'info' },
      { icon: 'swap_horiz', label: S.KPI_REVERSALS, value: money(k?.reversalsPaise), tone: 'amber' },
      { icon: 'warning', label: S.KPI_PENDING, value: String(k?.pendingOrFailed ?? 0), tone: 'err' },
    ];
  });

  readonly columns: readonly Column[] = [
    { key: 'id', header: S.COL_ID },
    { key: 'customerName', header: S.COL_CUSTOMER },
    { key: 'type', header: S.COL_TYPE },
    { key: 'amountPaise', header: S.COL_AMOUNT },
    { key: 'balanceAfterPaise', header: S.COL_BALANCE_AFTER },
    { key: 'at', header: S.COL_DATE },
    { key: 'status', header: S.COL_STATUS },
    { key: 'customerId', header: S.COL_ACTIONS },
  ];

  ngOnInit(): void {
    this.wallet
      .kpis()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((k) => this.kpis.set(k));
    this.load();
  }

  @HostListener('document:click')
  closePopovers(): void {
    this.filterOpen.set(false);
    this.menuFor.set(null);
  }

  patch(patch: Partial<TxnFilter>): void {
    this.filter.update((f) => ({ ...f, ...patch }));
    this.page.set(1);
    this.load();
  }

  clearFilters(): void {
    this.patch({ type: '', status: '' });
  }

  toggleFilter(event: Event): void {
    event.stopPropagation();
    this.menuFor.set(null);
    this.filterOpen.update((open) => !open);
  }

  toggleMenu(id: string, event: Event): void {
    event.stopPropagation();
    this.filterOpen.set(false);
    this.menuFor.update((current) => (current === id ? null : id));
  }

  goToPage(page: number): void {
    this.page.set(page);
    this.load();
  }

  text(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  private num(value: unknown): number {
    return typeof value === 'number' ? value : 0;
  }

  signed(value: unknown): string {
    return formatSignedRupees(this.num(value));
  }

  rupees(value: unknown): string {
    return formatRupees(this.num(value));
  }

  tone(value: unknown): string {
    const n = this.num(value);
    return n > 0 ? 'credit' : n < 0 ? 'debit' : 'zero';
  }

  when(value: unknown): string {
    return formatListDateTime(this.text(value));
  }

  typeBadge(t: unknown): string {
    return TYPE_BADGE[t as WalletTxnType] ?? TYPE_BADGE.REVERSAL;
  }

  typeIcon(t: unknown): string {
    return TYPE_ICON[t as WalletTxnType] ?? TYPE_ICON.REVERSAL;
  }

  typeLabel(t: unknown): string {
    return S.TYPE[t as WalletTxnType] ?? this.text(t);
  }

  statusBadge(s: unknown): string {
    return STATUS_BADGE[s as WalletTxnStatus] ?? STATUS_BADGE.PENDING;
  }

  statusIcon(s: unknown): string {
    return STATUS_ICON[s as WalletTxnStatus] ?? STATUS_ICON.PENDING;
  }

  statusLabel(s: unknown): string {
    return S.STATUS[s as WalletTxnStatus] ?? this.text(s);
  }

  private load(): void {
    this.wallet
      .list(this.filter(), this.page(), PAGE_SIZE)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        this.rows.set(res.items satisfies WalletTxnRow[]);
        this.total.set(res.total);
        this.page.set(res.page);
      });
  }
}
