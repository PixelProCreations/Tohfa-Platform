/** The small shared pieces of the Accounts & Finance views: header, KPI tiles, rows, record cards, search, "no access". */
import { ChangeDetectionStrategy, Component, computed, inject, input, model, output } from '@angular/core';
import { PricingEmptyComponent, PricingGateComponent, PricingSearchComponent } from '../pricing/pricing-parts.component';
import type { PagedList } from '../pricing/pricing.resource';
import type { DetailRow } from './finance-payouts.logic';
import type { Kpi, Tone } from './finance-reports.logic';
import { canOpen, type FinanceView } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';

/** The stylesheets of every view of this module. */
export const FIN_STYLES = ['../community/community-shared.css', '../produce/produce-shared.css', './finance-shared.css'];

@Component({
  selector: 'tohfa-fin-header',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <header class="ck-page-header">
      <div class="ck-title-wrap">
        <span class="ck-title-chip"><span class="material-symbols-outlined" aria-hidden="true">account_balance_wallet</span></span>
        <div>
          <h1 class="ck-title">{{ title() }}</h1>
          @if (subtitle()) {
            <p class="ck-subtitle">{{ subtitle() }}</p>
          }
        </div>
      </div>
      <div class="ck-header-actions">
        <ng-content></ng-content>
        <button type="button" class="btn pc-back-btn" data-testid="finance.back" (click)="nav.back()">
          <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
          <span>{{ t('saFinance.back') }}</span>
        </button>
      </div>
    </header>
  `,
})
export class FinanceHeaderComponent {
  readonly nav = inject(FinanceNav);
  readonly title = input.required<string>();
  readonly subtitle = input<string | null>(null);
  readonly t = ft;
}

/** The figures of a view. A tile that opens another view is a button, but only for a caller who may open it. */
@Component({
  selector: 'tohfa-fin-kpis',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <div class="pc-stats">
      @for (kpi of kpis(); track kpi.id) {
        <button
          type="button"
          class="pc-stat fin-kpi"
          [class.fin-kpi-static]="!opens(kpi)"
          [disabled]="!opens(kpi)"
          [attr.data-testid]="'finance.kpi.' + kpi.id"
          (click)="open(kpi)"
        >
          <span class="pc-stat-body">
            <span class="pc-stat-label">{{ kpi.label }}</span>
            <span class="pc-stat-value">{{ kpi.value }}</span>
            @if (kpi.sub) {
              <span class="pc-stat-sub">{{ kpi.sub }}</span>
            }
          </span>
        </button>
      }
    </div>
  `,
})
export class FinanceKpisComponent {
  private readonly nav = inject(FinanceNav);
  private readonly store = inject(FinanceStore);
  readonly kpis = input.required<readonly Kpi[]>();

  opens(kpi: Kpi): boolean {
    return kpi.opens !== undefined && (kpi.opens === 'purchases' || canOpen(kpi.opens, this.store.can));
  }

  open(kpi: Kpi): void {
    if (kpi.opens === 'purchases') this.nav.purchases();
    else if (kpi.opens !== undefined) this.nav.go({ view: kpi.opens });
  }
}

@Component({
  selector: 'tohfa-fin-rows',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    @for (row of rows(); track row.id) {
      <div class="kv" [class.fin-total]="row.total">
        <span class="kv-label">{{ row.label }}</span>
        <span class="kv-value" [attr.data-testid]="'finance.value.' + row.id">{{ row.value }}</span>
      </div>
    }
  `,
})
export class FinanceRowsComponent {
  readonly rows = input.required<readonly (DetailRow & { total?: boolean })[]>();
}

@Component({
  selector: 'tohfa-fin-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `<span [class]="'badge badge-' + tone()">{{ label() }}</span>`,
})
export class FinanceBadgeComponent {
  readonly label = input.required<string>();
  readonly tone = input.required<Tone>();
}

export interface FinanceRecord {
  id: string;
  title: string;
  status?: string;
  tone?: Tone;
  amount?: string;
  lines: readonly string[];
}

/** A list of records. `readOnly` draws plain cards for a list that opens nothing. */
@Component({
  selector: 'tohfa-fin-records',
  standalone: true,
  imports: [FinanceBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <div class="pc-cards">
      @for (row of rows(); track row.id) {
        <button type="button" class="pc-card-button fin-record" [class.fin-kpi-static]="readOnly()" [disabled]="readOnly()" data-testid="finance.record" (click)="opened.emit(row.id)">
          <span class="pc-card-button-main">
            <span class="row-between">
              <span class="name">{{ row.title }}</span>
              @if (row.status) {
                <tohfa-fin-badge [label]="row.status" [tone]="row.tone ?? 'muted'"></tohfa-fin-badge>
              }
            </span>
            @if (row.amount) {
              <span class="fin-amount">{{ row.amount }}</span>
            }
            @for (line of row.lines; track $index) {
              <span class="pc-line">{{ line }}</span>
            }
          </span>
          @if (!readOnly()) {
            <span class="material-symbols-outlined pc-card-arrow" aria-hidden="true">chevron_right</span>
          }
        </button>
      }
    </div>
  `,
})
export class FinanceRecordsComponent {
  readonly rows = input.required<readonly FinanceRecord[]>();
  readonly readOnly = input(false);
  readonly opened = output<string>();
}

/** The search box with the designed filter icon, which does nothing on mobile either: drawn disabled. */
@Component({
  selector: 'tohfa-fin-search',
  standalone: true,
  imports: [PricingSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <div class="ck-filter-shell">
      <div class="pc-toolbar pc-flush">
        <tohfa-pr-search class="spacer" [placeholder]="placeholder()" [(value)]="value"></tohfa-pr-search>
        <button type="button" class="btn" disabled [attr.aria-label]="t('finance.web.filterUnavailable')" [title]="t('finance.web.filterUnavailable')">
          <span class="material-symbols-outlined" aria-hidden="true">tune</span>
        </button>
      </div>
      @if (counter()) {
        <span class="caption" data-testid="finance.counter">{{ counter() }}</span>
      }
    </div>
  `,
})
export class FinanceSearchComponent {
  readonly placeholder = input.required<string>();
  readonly counter = input<string | null>(null);
  readonly value = model.required<string>();
  readonly t = ft;
}

/** "Load more", or the failure of the last page with its retry, under a paged list. */
@Component({
  selector: 'tohfa-fin-more',
  standalone: true,
  imports: [PricingGateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    @if (list().error(); as err) {
      <tohfa-pr-gate [ready]="true" [error]="err" (retry)="list().hasMore() ? list().loadMore() : list().reload()"></tohfa-pr-gate>
    } @else if (list().hasMore()) {
      <div class="btn-row">
        <button type="button" class="btn" data-testid="finance.loadMore" [disabled]="list().loading()" (click)="list().loadMore()">
          {{ list().loading() ? t('async.loading') : t('finance.vouchers.loadMore') }}
        </button>
      </div>
    }
  `,
})
export class FinanceMoreComponent {
  readonly list = input.required<Pick<PagedList<unknown>, 'error' | 'hasMore' | 'loading' | 'loadMore' | 'reload'>>();
  readonly t = ft;
}

const DENIED_TITLE: Partial<Record<FinanceView, Parameters<typeof ft>[0]>> = {
  expenses: 'finance.expenses.title',
  'expense-new': 'finance.addExpense.title',
  expense: 'finance.expenseDetail.title',
  vouchers: 'finance.vouchers.title',
  voucher: 'finance.voucherDetail.title',
  'expense-categories': 'finance.categories.title',
  sale: 'finance.revenueDetail.title',
  'daily-cash': 'dailyCash.notAvailableTitle',
};

/** A view the caller holds no docs/rbac.json code for: nothing is requested. The server enforces it again. */
@Component({
  selector: 'tohfa-fin-denied',
  standalone: true,
  imports: [FinanceHeaderComponent, PricingEmptyComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <tohfa-fin-header [title]="t('finance.web.title')"></tohfa-fin-header>
    <tohfa-pr-empty [title]="text()" [body]="t('finance.notAvailable.message')"></tohfa-pr-empty>
  `,
})
export class FinanceDeniedComponent {
  private readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly text = computed(() => ft('finance.notAvailable.title', { title: ft(DENIED_TITLE[this.nav.view()] ?? 'finance.web.title') }));
}

/** What nearly every view of this module draws. */
export const FIN_PARTS = [
  FinanceHeaderComponent,
  FinanceKpisComponent,
  FinanceRowsComponent,
  FinanceBadgeComponent,
  FinanceRecordsComponent,
  FinanceSearchComponent,
  FinanceMoreComponent,
  PricingEmptyComponent,
  PricingGateComponent,
] as const;
