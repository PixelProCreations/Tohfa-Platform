/** Payout Batch list (mobile PayoutBatchListScreen). Date Range and Filters only answer with a notice, as on mobile. */
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { PricingSearchComponent } from '../pricing/pricing-parts.component';
import { PagedList } from '../pricing/pricing.resource';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { BATCH_TABS, batchCounts, batchRow, batchSearch, type BatchTab } from './finance-payouts.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { ft } from './finance.strings';
import type { PayoutBatchDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-batches',
  standalone: true,
  imports: [...FIN_PARTS, PricingSearchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.batches.title')" [subtitle]="t('finance.web.batches.subtitle')"></tohfa-fin-header>
    <tohfa-fin-kpis [kpis]="kpis()"></tohfa-fin-kpis>
    <div class="ck-filter-shell fin-filters">
      <div class="chips">
        @for (b of tabs; track b) {
          <button type="button" class="chip" [class.selected]="tab() === b" [attr.aria-pressed]="tab() === b" (click)="tab.set(b)">{{ chip(b) }}</button>
        }
      </div>
      <div class="pc-toolbar pc-flush">
        <tohfa-pr-search class="spacer" [placeholder]="t('finance.web.batches.search')" [(value)]="search"></tohfa-pr-search>
        <button type="button" class="btn" data-testid="finance.batches.date" (click)="dialogs.notice(t('finance.web.batches.date'), t('finance.web.batches.dateNotice'))">{{ t('finance.web.batches.date') }}</button>
        <button type="button" class="btn" data-testid="finance.batches.filters" (click)="dialogs.notice(t('finance.web.batches.filters'), t('finance.web.batches.filtersNotice'))">{{ t('finance.web.batches.filters') }}</button>
      </div>
      <p class="caption pc-flush">{{ t('finance.web.batches.searchHint') }}</p>
    </div>
    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else {
      <div class="row-between">
        <h2 class="section-title">{{ t('finance.web.batches.heading') }}</h2>
        <span class="caption">{{ t('finance.web.batches.total', { count: counts().All }) }}</span>
      </div>
      @if (rows().length === 0) {
        <tohfa-pr-empty [title]="t('finance.web.batches.empty')"></tohfa-pr-empty>
      } @else {
        <tohfa-fin-records [rows]="rows()" (opened)="nav.go({ view: 'batch', id: $event })"></tohfa-fin-records>
      }
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class FinanceBatchesComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly dialogs = inject(ProduceDialogs);
  readonly t = ft;
  readonly tabs = BATCH_TABS;
  readonly tab = signal<BatchTab>('All');
  readonly search = signal('');
  readonly list = new PagedList<PayoutBatchDto>(true);

  readonly counts = computed(() => batchCounts(this.list.complete() ? this.list.items() : undefined));
  readonly kpis = computed(() => {
    const counts = this.counts();
    return [
      { id: 'batches', label: ft('finance.web.batches.kpi.total'), sub: ft('finance.web.batches.kpi.totalSub'), value: counts.All },
      { id: 'completed', label: ft('finance.web.batches.status.Completed'), sub: ft('finance.web.batches.kpi.completedSub'), value: counts.Completed },
      { id: 'processing', label: ft('finance.web.batches.status.Processing'), sub: ft('finance.web.batches.kpi.processingSub'), value: counts.Processing },
      { id: 'awaiting', label: ft('finance.web.batches.status.Awaiting Approval'), sub: ft('finance.web.batches.kpi.awaitingSub'), value: counts['Awaiting Approval'] },
    ];
  });
  readonly rows = computed<FinanceRecord[]>(() =>
    batchSearch(this.list.items().map(batchRow), this.tab(), this.search()).map((r) => ({
      id: r.id,
      title: r.code,
      status: ft(`finance.web.batches.status.${r.status}`),
      tone: r.tone,
      amount: r.amount,
      lines: [
        ft('finance.web.batches.row.farmers', { count: r.farmers }),
        ft('finance.web.batches.row.settlement', { date: r.settlement }),
        ft('finance.web.batches.row.createdBy', { name: r.createdBy }),
        ft('finance.web.batches.row.method', { method: NO_VALUE }),
      ],
    })),
  );

  constructor() {
    this.list.load((cursor) => this.api.batches(cursor));
  }

  chip(tab: BatchTab): string {
    const label = tab === 'All' ? ft('finance.web.batches.kpi.totalSub') : ft(`finance.web.batches.status.${tab}`);
    return `${label} (${this.counts()[tab]})`;
  }
}
