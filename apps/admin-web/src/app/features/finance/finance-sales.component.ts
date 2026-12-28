/** Sales Income & Revenue (mobile SalesIncomeRevenueScreen) and one revenue record (RevenueDetailScreen), BR-63. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE, dayAndTime, dayOnly, orDash } from '../audits/audits-dates.logic';
import { Resource } from '../produce/produce.resource';
import { moneyText } from './finance-money.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { searchRows } from './finance-records.logic';
import { channelLabel, countText, paymentMethodLabel, saleRow, salesIncomeKpis } from './finance-reports.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { RevenueDetailDto, RevenueListDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-sales',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.sales.title')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <tohfa-fin-search [placeholder]="t('finance.web.search')" [counter]="counter()" [(value)]="search"></tohfa-fin-search>
    @if (list.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      <tohfa-pr-empty [title]="t(search().trim() ? 'wiringFinance.salesIncome.noMatch' : 'wiringFinance.salesIncome.empty')"></tohfa-pr-empty>
    } @else {
      <tohfa-fin-records [rows]="rows()" (opened)="nav.go({ view: 'sale', id: $event })"></tohfa-fin-records>
    }
  `,
})
export class FinanceSalesComponent {
  private readonly api = inject(FinanceService);
  private readonly store = inject(FinanceStore);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly search = signal('');
  readonly list = new Resource<RevenueListDto>();

  readonly kpis = computed(() => salesIncomeKpis(this.list.data()?.summary.total));
  /** The server's own count and channels, never one page's length. */
  readonly counter = computed(() => {
    const summary = this.list.data()?.summary;
    return ft('wiringFinance.salesIncome.counter', { count: countText(summary?.count), channels: countText(summary?.byChannel.length) });
  });
  readonly rows = computed<FinanceRecord[]>(() => {
    const rows = (this.list.data()?.items ?? []).map((item) => saleRow(item, (id) => this.store.warehouseName(id)));
    return searchRows(rows, this.search(), (r) => [r.title, r.status, r.line1, r.line2]).map((r) => ({ ...r, lines: [r.line1, r.line2] }));
  });

  constructor() {
    this.store.loadWarehouses();
    this.list.load('revenue', () => this.api.revenue());
  }
}

@Component({
  selector: 'tohfa-fin-sale',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.revenueDetail.title')"></tohfa-fin-header>
    @if (id === undefined) {
      <tohfa-pr-empty [title]="t('finance.revenueDetail.notFound.title')" [body]="t('finance.revenueDetail.notFound.subtitle')"></tohfa-pr-empty>
    } @else if (sale.data() === undefined) {
      <tohfa-pr-gate [ready]="false" [error]="sale.error()" (retry)="sale.reload()"></tohfa-pr-gate>
    } @else {
      <div class="grid-2">
        <section class="card">
          <h2 class="section-title">{{ t('finance.revenueDetail.section.payment') }}</h2>
          <tohfa-fin-rows [rows]="payment()"></tohfa-fin-rows>
        </section>
        <section class="card">
          <h2 class="section-title">{{ t('finance.revenueDetail.section.order') }}</h2>
          <tohfa-fin-rows [rows]="order()"></tohfa-fin-rows>
        </section>
        <section class="card">
          <h2 class="section-title">{{ t('finance.revenueDetail.section.invoice') }}</h2>
          @if (sale.data()?.invoiceNumber) {
            <tohfa-fin-rows [rows]="invoice()"></tohfa-fin-rows>
          } @else {
            <p class="caption">{{ t('finance.revenueDetail.noInvoice') }}</p>
          }
        </section>
      </div>
    }
  `,
})
export class FinanceSaleComponent {
  private readonly api = inject(FinanceService);
  readonly t = ft;
  readonly id = inject(FinanceNav).target().id;
  readonly sale = new Resource<RevenueDetailDto>();

  readonly payment = computed(() => {
    const s = this.sale.data();
    return [
      { id: 'amount', label: ft('finance.revenueDetail.field.amount'), value: moneyText(s?.totalAmount), total: true },
      { id: 'gst', label: ft('finance.revenueDetail.field.gst'), value: moneyText(s?.gstAmount) },
      { id: 'channel', label: ft('finance.revenueDetail.field.channel'), value: s ? channelLabel(s.channel) : NO_VALUE },
      { id: 'method', label: ft('finance.revenueDetail.field.paymentMethod'), value: s ? paymentMethodLabel(s.paymentMethod) : NO_VALUE },
      { id: 'paymentStatus', label: ft('finance.revenueDetail.field.paymentStatus'), value: orDash(s?.paymentStatus) },
      { id: 'completed', label: ft('finance.revenueDetail.field.completedAt'), value: dayOnly(s?.completedAt) },
    ];
  });
  readonly order = computed(() => [
    { id: 'orderStatus', label: ft('finance.revenueDetail.field.orderStatus'), value: orDash(this.sale.data()?.status) },
    { id: 'placed', label: ft('finance.revenueDetail.field.placedAt'), value: dayAndTime(this.sale.data()?.placedAt) },
  ]);
  readonly invoice = computed(() => [
    { id: 'invoiceNumber', label: ft('finance.revenueDetail.field.invoiceNumber'), value: orDash(this.sale.data()?.invoiceNumber) },
    { id: 'invoiceStatus', label: ft('finance.revenueDetail.field.invoiceStatus'), value: orDash(this.sale.data()?.invoiceStatus) },
  ]);

  constructor() {
    const id = this.id;
    if (id !== undefined) this.sale.load(id, () => this.api.sale(id));
  }
}
