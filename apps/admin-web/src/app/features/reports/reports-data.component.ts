/** One operational report: its figures and breakdowns, for the period and warehouse chosen on the hub (mobile ReportsScreen views). */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { SALES_CHANNELS, type SalesChannel } from './reports-api.logic';
import {
  cashTopupsBody,
  customersBody,
  expensesBody,
  inventoryBody,
  receivingBody,
  returnsBody,
  revenueBody,
  salesBody,
  salesChannelLabel,
  type LoadedReports,
  type ReportBody,
} from './reports-data.logic';
import { RP_PARTS, RP_STYLES } from './reports-parts.component';
import { CARD_KEY, DATA_VIEWS, type DataView } from './reports-views.logic';
import { ReportsNav } from './reports.nav';
import { ReportsStore } from './reports.store';
import { rt } from './reports.strings';

@Component({
  selector: 'tohfa-rp-data',
  standalone: true,
  imports: [...RP_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: RP_STYLES,
  template: `
    <tohfa-rp-header [title]="title" [subtitle]="subtitle()"></tohfa-rp-header>
    @if (view === 'sales') {
      <tohfa-rp-chips name="channel" [label]="t('reports.sales.kpi.channel')" [options]="channels" [value]="channel()" (valueChange)="setChannel($event)"></tohfa-rp-chips>
    } @else if (view === 'inventory') {
      <tohfa-pr-search class="fin-block" [placeholder]="t('reports.inventory.searchPlaceholder')" [(value)]="search"></tohfa-pr-search>
    }

    @if (body(); as b) {
      @if (b.hasData) {
        <tohfa-rp-kpis [kpis]="b.kpis"></tohfa-rp-kpis>
        <div class="rp-breakdowns">
          @for (section of b.sections; track section.id) {
            <section class="card">
              <h2 class="section-title">{{ section.title }}</h2>
              <tohfa-rp-rows [rows]="section.rows"></tohfa-rp-rows>
              @if (section.rows.length === 0) {
                <p class="caption" role="status">{{ view === 'inventory' ? t('reports.inventory.noMatch') : t('wiringReports.common.noData') }}</p>
              }
            </section>
          }
        </div>
      } @else {
        <tohfa-pr-empty [title]="t(emptyKeys.title)" [body]="t(emptyKeys.body)"></tohfa-pr-empty>
      }
    } @else {
      <tohfa-pr-gate [ready]="false" [error]="resource.error()" (retry)="resource.reload()"></tohfa-pr-gate>
    }
  `,
})
export class ReportsDataComponent {
  readonly store = inject(ReportsStore);
  readonly t = rt;
  /** The host builds a new component for each view. */
  readonly view: DataView = toDataView(inject(ReportsNav).view());
  private readonly part = DATA_VIEWS[this.view];
  readonly resource = this.store.reports[this.part];

  readonly title = rt(`reports.card.${CARD_KEY[this.view]}.title`);
  readonly emptyKeys = { title: `reports.${CARD_KEY[this.view]}.empty.title`, body: `reports.${CARD_KEY[this.view]}.empty.subtitle` } as const;
  readonly channel = signal<SalesChannel>('');
  readonly search = signal('');
  readonly channels = ['' as const, ...SALES_CHANNELS].map((value) => ({ value, label: salesChannelLabel(value) }));

  readonly subtitle = computed(() => {
    switch (this.view) {
      case 'inventory':
        return rt('reports.inventory.snapshotSubtitle', { warehouse: this.store.scopeName() });
      case 'revenue':
      case 'expenses':
        return this.store.financeSubtitle();
      default:
        return this.store.rangeSubtitle();
    }
  });
  readonly body = computed(() => bodyOf(this.view, this.store.loaded(), this.channel(), this.search()));

  constructor() {
    // The scope in the subtitle is named; the hub may not have been opened first.
    this.store.loadWarehouses();
    effect(
      () => {
        const channel = this.channel();
        untracked(() => this.store.load(this.part, channel));
      },
      { allowSignalWrites: true },
    );
  }

  setChannel(value: string): void {
    this.channel.set(SALES_CHANNELS.find((channel) => channel === value) ?? '');
  }
}

function toDataView(view: string): DataView {
  return view in DATA_VIEWS ? (view as DataView) : 'sales';
}

function bodyOf(view: DataView, r: LoadedReports, channel: SalesChannel, search: string): ReportBody | undefined {
  switch (view) {
    case 'sales':
      return r.sales && salesBody(r.sales, channel);
    case 'inventory':
      return r.inventory && inventoryBody(r.inventory, search);
    case 'receiving':
      return r.receiving && receivingBody(r.receiving);
    case 'customers':
      return r.customers && customersBody(r.customers);
    case 'cash-topups':
      return r.cashTopups && cashTopupsBody(r.cashTopups);
    case 'returns':
      return r.returns && returnsBody(r.returns);
    case 'revenue':
      return r.revenue && revenueBody(r.revenue);
    case 'expenses':
      return r.expenses && expensesBody(r.expenses);
  }
}
