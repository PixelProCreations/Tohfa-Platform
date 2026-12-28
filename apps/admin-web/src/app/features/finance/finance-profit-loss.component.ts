/**
 * Profit & Loss (mobile ProfitLossScreen): the revenue and expense reports of one period. Cost, profit and margin are
 * dashed, the warehouse filter and the export are drawn disabled: no endpoint gives them.
 */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { Resource, inputValue } from '../produce/produce.resource';
import { PROFIT_LOSS_PERIODS, profitLossRange, todayInIndia, type ProfitLossPeriod } from './finance-dates.logic';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES } from './finance-parts.component';
import { profitLossKpis, profitLossRows } from './finance-reports.logic';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { FinanceReportDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-profit-loss',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.pl.title')">
      <select class="select pc-filter-select" data-testid="finance.pl.period" [attr.aria-label]="t('wiringFinance.profitLoss.periodTitle')" (change)="setPeriod($event)">
        @for (key of periods; track key) {
          <option [value]="key" [selected]="key === period()">{{ periodText(key) }}</option>
        }
      </select>
      <select class="select pc-filter-select" disabled [attr.aria-label]="t('finance.web.pl.warehouse')">
        <option>{{ t('wiringFinance.profitLoss.allWarehouses') }}</option>
      </select>
    </tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>

    <div class="pc-toolbar">
      <div class="chips">
        <button type="button" class="chip" [class.selected]="!byWarehouse()" [attr.aria-pressed]="!byWarehouse()" (click)="byWarehouse.set(false)">{{ t('finance.web.pl.summary') }}</button>
        <button type="button" class="chip" data-testid="finance.pl.byWarehouse" [class.selected]="byWarehouse()" [attr.aria-pressed]="byWarehouse()" (click)="byWarehouse.set(true)">{{ t('finance.web.pl.byWarehouse') }}</button>
      </div>
      <button type="button" class="btn" disabled data-testid="finance.pl.export" [title]="t('wiringFinance.pl.exportUnavailable')">{{ t('finance.web.pl.export') }}</button>
    </div>

    @if (byWarehouse()) {
      <section class="card">
        <h2 class="section-title">{{ t('finance.web.pl.performance') }}</h2>
        @if (store.warehouses.data() === undefined) {
          <tohfa-pr-gate [ready]="false" [error]="store.warehouses.error()" (retry)="store.warehouses.reload()"></tohfa-pr-gate>
        } @else {
          <div class="fin-table-wrap">
            <table class="fin-table">
              <thead>
                <tr>
                  <th scope="col">{{ t('finance.web.pl.warehouse') }}</th>
                  <th scope="col" class="num">{{ t('finance.web.pl.revenue') }}</th>
                  <th scope="col" class="num">{{ t('finance.web.pl.expenses') }}</th>
                  <th scope="col" class="num">{{ t('finance.web.pl.net') }}</th>
                  <th scope="col" class="num">{{ t('finance.web.pl.margin') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (w of store.warehouses.data(); track w.id) {
                  <tr>
                    <th scope="row">{{ w.name }}<br /><span class="caption">{{ breakdown }}</span></th>
                    <td class="num">{{ dash }}</td>
                    <td class="num">{{ dash }}</td>
                    <td class="num">{{ dash }}</td>
                    <td class="num">{{ dash }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          @if (store.warehouses.data()?.length === 0) {
            <tohfa-pr-empty [title]="t('wiringFinance.warehouses.empty')"></tohfa-pr-empty>
          }
        }
      </section>
    } @else if (!ready()) {
      <tohfa-pr-gate [ready]="false" [error]="error()" (retry)="load()"></tohfa-pr-gate>
    } @else {
      <div class="grid-2">
        <section class="card">
          <h2 class="section-title">{{ t('finance.web.pl.statement') }}</h2>
          <tohfa-fin-rows [rows]="rows()"></tohfa-fin-rows>
        </section>
        <section class="card">
          <h2 class="section-title">{{ t('finance.web.pl.comparison') }}</h2>
          <tohfa-fin-rows [rows]="comparison()"></tohfa-fin-rows>
        </section>
      </div>
    }
  `,
})
export class FinanceProfitLossComponent {
  private readonly api = inject(FinanceService);
  readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly dash = NO_VALUE;
  readonly periods = PROFIT_LOSS_PERIODS;
  readonly breakdown = ft('finance.web.pl.breakdown', { value: NO_VALUE });

  readonly period = signal<ProfitLossPeriod>('thisMonth');
  readonly byWarehouse = signal(false);
  private readonly revenue = new Resource<FinanceReportDto>();
  private readonly expenses = new Resource<FinanceReportDto>();

  readonly ready = computed(() => this.revenue.data() !== undefined && this.expenses.data() !== undefined);
  readonly error = computed(() => this.revenue.error() ?? this.expenses.error());
  private readonly earned = computed(() => this.revenue.data()?.summary.total);
  private readonly spent = computed(() => this.expenses.data()?.summary.total);
  readonly kpis = computed(() => profitLossKpis(this.earned(), this.spent()));
  readonly rows = computed(() => profitLossRows(this.earned(), this.spent()));
  readonly comparison = computed(() => [
    { id: 'current', label: this.periodText(this.period()), value: moneyText(this.earned()) },
    { id: 'previous', label: ft('finance.web.pl.previous'), value: NO_VALUE },
    { id: 'growth', label: ft('finance.web.pl.versus'), value: NO_VALUE },
  ]);

  constructor() {
    this.store.loadWarehouses();
    effect(
      () => {
        this.period();
        untracked(() => this.load());
      },
      { allowSignalWrites: true },
    );
  }

  load(): void {
    const period = this.period();
    const range = profitLossRange(period, todayInIndia());
    this.revenue.load(period, () => this.api.revenueReport(range));
    this.expenses.load(period, () => this.api.expenseReport(range));
  }

  periodText(period: ProfitLossPeriod): string {
    return ft(`wiringFinance.profitLoss.period.${period}`);
  }

  setPeriod(event: Event): void {
    this.period.set(PROFIT_LOSS_PERIODS.find((p) => p === inputValue(event)) ?? 'thisMonth');
  }
}
