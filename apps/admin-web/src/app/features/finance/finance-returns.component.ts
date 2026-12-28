/** Returns, RMA & Refunds (mobile ReturnsRmaRefundsScreen) and one return, both read-only here as on mobile. */
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { NO_VALUE, dayOnly, orDash } from '../audits/audits-dates.logic';
import { PagedList } from '../pricing/pricing.resource';
import { Resource } from '../produce/produce.resource';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { returnOrderRows, returnReference, returnRow, returnStatusLabel, returnTimeline, returnsCounter, searchRows } from './finance-records.logic';
import { PERM } from './finance-views.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { FinanceStore } from './finance.store';
import { ft } from './finance.strings';
import type { ReturnDetailDto, ReturnHistoryDto, ReturnOrderDto, ReturnSummaryDto } from './finance.types';

@Component({
  selector: 'tohfa-fin-returns',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.returns.title')"></tohfa-fin-header>
    <tohfa-fin-search [placeholder]="t('finance.web.searchShort')" [counter]="counter()" [(value)]="search"></tohfa-fin-search>
    @if (!list.loaded()) {
      <tohfa-pr-gate [ready]="false" [error]="list.error()" (retry)="list.reload()"></tohfa-pr-gate>
    } @else {
      @if (rows().length === 0) {
        @if (search().trim()) {
          <tohfa-pr-empty [title]="t('wiringPayouts.returns.empty.search')"></tohfa-pr-empty>
        } @else {
          <tohfa-pr-empty [title]="t('wiringPayouts.returns.empty.title')" [body]="t('wiringPayouts.returns.empty.subtitle')"></tohfa-pr-empty>
        }
      } @else {
        <tohfa-fin-records [rows]="rows()" (opened)="nav.go({ view: 'return', id: $event })"></tohfa-fin-records>
      }
      <tohfa-fin-more [list]="list"></tohfa-fin-more>
    }
  `,
})
export class FinanceReturnsComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly search = signal('');
  readonly list = new PagedList<ReturnSummaryDto>();
  readonly counter = computed(() => returnsCounter(this.list.items(), this.list.complete()));
  readonly rows = computed<FinanceRecord[]>(() =>
    searchRows(this.list.items().map(returnRow), this.search(), (r) => [r.reference, r.status, r.reason]).map((r) => ({
      id: r.id,
      title: r.reference,
      status: r.status,
      tone: r.tone,
      lines: [r.reason, r.created, r.action],
    })),
  );

  constructor() {
    this.list.load((cursor) => this.api.returns(cursor));
  }
}

@Component({
  selector: 'tohfa-fin-return',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('returns.detail.title')" [subtitle]="subtitle()"></tohfa-fin-header>
    @if (id === undefined) {
      <tohfa-pr-empty [title]="t('returns.detail.notFound')"></tohfa-pr-empty>
    } @else {
      @if (detail.data(); as d) {
        <section class="card">
          <h2 class="name">{{ dash(order.data()?.buyer?.name) }}</h2>
          <p class="caption">{{ dash(order.data()?.buyer?.customerCode) }} · {{ dash(order.data()?.buyer?.mobileMasked) }}</p>
        </section>
        <div class="grid-2">
          <section class="card">
            <h2 class="section-title">{{ t('finance.web.return.orderInfo') }}</h2>
            <tohfa-fin-rows [rows]="orderRows()"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('finance.web.return.productInfo') }}</h2>
            <tohfa-fin-rows [rows]="product(d)"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('returns.detail.issueSection') }}</h2>
            <tohfa-fin-rows [rows]="issue(d)"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('returns.detail.evidence') }}</h2>
            @if (d.photos?.length) {
              <div class="fin-photos">
                @for (photo of d.photos; track photo) {
                  <a [href]="photo" target="_blank" rel="noopener noreferrer"><img [src]="photo" [alt]="t('returns.detail.evidencePhoto', { n: $index + 1 })" /></a>
                }
              </div>
            } @else {
              <p class="caption">{{ t('returns.detail.evidenceEmpty') }}</p>
            }
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('returns.detail.ticketSection') }}</h2>
            <tohfa-fin-rows [rows]="ticket(d)"></tohfa-fin-rows>
          </section>
          <section class="card">
            <h2 class="section-title">{{ t('finance.web.return.details') }}</h2>
            <tohfa-fin-rows [rows]="quantities(d)"></tohfa-fin-rows>
          </section>
        </div>
        <section class="card">
          <h2 class="section-title">{{ t('finance.web.return.timeline') }}</h2>
          @if (timeline().length > 0) {
            <ol class="fin-steps">
              @for (step of timeline(); track step.id) {
                <li><span class="name">{{ step.title }}</span><span class="pc-line">{{ step.time }}</span></li>
              }
            </ol>
          } @else {
            <p class="caption">{{ history.loading() ? t('async.loading') : t('wiringPayouts.returns.detail.noHistory') }}</p>
          }
        </section>
        <div class="btn-row">
          <button type="button" class="btn" disabled data-testid="finance.return.intimate">{{ t('finance.web.return.intimate') }}</button>
        </div>
      } @else {
        <tohfa-pr-gate [ready]="false" [error]="detail.error()" (retry)="detail.reload()"></tohfa-pr-gate>
      }
    }
  `,
})
export class FinanceReturnComponent {
  private readonly api = inject(FinanceService);
  private readonly store = inject(FinanceStore);
  readonly t = ft;
  readonly dash = orDash;
  readonly id = inject(FinanceNav).target().id;
  readonly detail = new Resource<ReturnDetailDto>();
  readonly history = new Resource<ReturnHistoryDto>();
  readonly order = new Resource<ReturnOrderDto>();

  readonly subtitle = computed(() => {
    const d = this.detail.data();
    return d === undefined ? null : ft('finance.web.return.subtitle', { reference: returnReference(d.id), status: returnStatusLabel(d.status) });
  });
  readonly orderRows = computed(() => returnOrderRows(this.order.data()));
  readonly timeline = computed(() => {
    const history = this.history.data();
    return history === undefined ? [] : returnTimeline(history);
  });

  constructor() {
    const id = this.id;
    if (id === undefined) return;
    this.detail.load(id, () => this.api.returnRequest(id));
    this.history.load(id, () => this.api.returnHistory(id));
    // The return names its order only once it is in; the order has its own permission, so without it the rows are dashes.
    effect(
      () => {
        const orderId = this.detail.data()?.orderId;
        untracked(() => {
          if (orderId !== undefined && this.store.can(PERM.orders)) this.order.ensure(orderId, () => this.api.order(orderId));
        });
      },
      { allowSignalWrites: true },
    );
  }

  /** The API names no produce, grade or price for a returned item: dashes. */
  product(d: ReturnDetailDto): { id: string; label: string; value: string }[] {
    return [
      { id: 'produce', label: ft('finance.web.payout.produce'), value: NO_VALUE },
      { id: 'productQty', label: ft('finance.web.return.quantity'), value: this.quantity(d) },
      { id: 'grade', label: ft('finance.web.return.grade'), value: NO_VALUE },
      { id: 'unitPrice', label: ft('finance.web.return.unitPrice'), value: NO_VALUE },
      { id: 'lineTotal', label: ft('finance.web.return.lineTotal'), value: NO_VALUE },
    ];
  }

  issue(d: ReturnDetailDto): { id: string; label: string; value: string }[] {
    return [
      { id: 'reason', label: ft('returns.detail.reason'), value: orDash(d.reason) },
      { id: 'reported', label: ft('returns.detail.reported'), value: dayOnly(d.createdAt) },
      { id: 'description', label: ft('finance.web.return.description'), value: orDash(d.note) },
    ];
  }

  ticket(d: ReturnDetailDto): { id: string; label: string; value: string }[] {
    return [
      { id: 'ticketId', label: ft('finance.web.return.ticketId'), value: NO_VALUE },
      { id: 'rmaNumber', label: ft('finance.web.return.rmaNumber'), value: returnReference(d.id) },
    ];
  }

  quantities(d: ReturnDetailDto): { id: string; label: string; value: string }[] {
    return [
      { id: 'returnQuantity', label: ft('returns.detail.quantitySection'), value: this.quantity(d) },
      { id: 'resolution', label: ft('returns.detail.resolutionSection'), value: NO_VALUE },
    ];
  }

  /** Quantities of different produce are never added up. */
  private quantity(d: ReturnDetailDto): string {
    const [item, ...others] = d.items;
    return item === undefined || others.length > 0 ? NO_VALUE : ft('finance.web.kg', { qty: item.requestedQty });
  }
}
