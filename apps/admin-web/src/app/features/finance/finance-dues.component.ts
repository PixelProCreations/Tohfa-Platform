/** Purchase Dues & Farmer Payouts (mobile PurchaseDuesPayoutsScreen): payouts and unrequested dues, read-only. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { PagedList } from '../pricing/pricing.resource';
import { Resource } from '../produce/produce.resource';
import { PAGE_LIMIT } from './finance-api.logic';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { dueRow, duesKpis, payoutRecordRow } from './finance-payouts.logic';
import { searchRows } from './finance-records.logic';
import { countText } from './finance-reports.logic';
import { FinanceService } from './finance.service';
import { ft } from './finance.strings';
import type { PayoutDuesDto, PayoutListItemDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-dues',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.dues.title')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <tohfa-fin-search [placeholder]="t('finance.web.search')" [counter]="counter()" [(value)]="search"></tohfa-fin-search>
    @if (!ready()) {
      <tohfa-pr-gate [ready]="false" [error]="payouts.error() ?? dues.error()" (retry)="load()"></tohfa-pr-gate>
    } @else if (rows().length === 0) {
      @if (search().trim()) {
        <tohfa-pr-empty [title]="t('wiringPayouts.purchaseDues.empty.search')"></tohfa-pr-empty>
      } @else {
        <tohfa-pr-empty [title]="t('wiringPayouts.purchaseDues.empty.title')" [body]="t('wiringPayouts.purchaseDues.empty.subtitle')"></tohfa-pr-empty>
      }
    } @else {
      <tohfa-fin-records [rows]="rows()" [readOnly]="true"></tohfa-fin-records>
    }
  `,
})
export class FinanceDuesComponent {
  private readonly api = inject(FinanceService);
  readonly t = ft;
  readonly search = signal('');
  readonly payouts = new PagedList<PayoutListItemDto>(true);
  readonly dues = new Resource<PayoutDuesDto>();

  readonly ready = computed(() => this.payouts.loaded() && this.dues.data() !== undefined);
  readonly kpis = computed(() => duesKpis(this.payouts.items(), this.payouts.complete()));
  readonly counter = computed(() => {
    const dues = this.dues.data();
    return ft('wiringPayouts.purchaseDues.counter', {
      payouts: this.payouts.complete() ? this.payouts.items().length : NO_VALUE,
      dues: dues === undefined || dues.page.hasMore ? NO_VALUE : countText(dues.items.length),
    });
  });
  readonly rows = computed<FinanceRecord[]>(() => {
    const all = [...this.payouts.items().map(payoutRecordRow), ...(this.dues.data()?.items ?? []).map(dueRow)];
    return searchRows(all, this.search(), (r) => [r.title, r.status, r.line1]).map((r) => ({ ...r, lines: r.line2 === null ? [r.line1] : [r.line1, r.line2] }));
  });

  constructor() {
    this.load();
  }

  load(): void {
    this.payouts.load((cursor) => this.api.payouts({ cursor, limit: PAGE_LIMIT }));
    this.dues.load('dues', () => this.api.payoutDues());
  }
}
