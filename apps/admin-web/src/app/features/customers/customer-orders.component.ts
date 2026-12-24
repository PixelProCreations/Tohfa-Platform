/**
 * Customer Orders (view `customer_orders`), aligned with mobile CustomerOrdersScreen.
 *
 * GET /admin/customers/{id}/orders (customer.purchase_history.view), cursor paged. The tabs (All /
 * Active / Completed / Cancelled) and the search (order number or invoice) narrow what is loaded,
 * as on mobile: the API filters by neither. The filter button is drawn inert, as on mobile (no API
 * behind its fields).
 *
 * "View Details" is not drawn: mobile opens its order detail screen, and the web has no order
 * detail screen to open yet (Purchase & Sales has no `:id` route), so the card does not navigate.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, type OnInit, Output, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent } from './customers-parts.component';
import { PagedList } from './customers-paging';
import {
  CUSTOMER_PURCHASES_PERMISSION,
  ORDER_TABS,
  filterOrders,
  toCustomerOrderRow,
  type AdminCustomerOrderDto,
  type CustomerOrderRow,
  type OrderTab,
} from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DETAIL_STRINGS, ERROR_STRINGS, ORDERS_STRINGS } from './customers.strings';

@Component({
  selector: 'tohfa-customer-orders',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  template: `
    <tohfa-customer-page-header [title]="s.TITLE" [subtitle]="customerName" icon="receipt_long" backText="Back to Customer" (back)="back.emit()">
      <button type="button" class="icon-btn" disabled [attr.aria-label]="s.FILTER_A11Y" [title]="s.FILTER_A11Y">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
      </button>
    </tohfa-customer-page-header>

    <div class="chip-row" role="group">
      <button
        *ngFor="let t of tabs"
        type="button"
        class="chip"
        [class.selected]="tab() === t"
        [attr.aria-pressed]="tab() === t"
        (click)="tab.set(t)"
      >
        {{ s.TAB[t] }}
      </button>
    </div>
    <div class="toolbar">
      <label class="search-box">
        <span class="sr-only">{{ s.SEARCH_PLACEHOLDER }}</span>
        <span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>
        <input type="search" class="search-input" [placeholder]="s.SEARCH_PLACEHOLDER" [value]="query()" (input)="query.set($any($event.target).value)" autocomplete="off" />
      </label>
    </div>

    <tohfa-customer-state *ngIf="!canView" kind="error" [message]="forbidden" [retryable]="false"></tohfa-customer-state>
    <ng-container *ngIf="canView">
      <tohfa-customer-state *ngIf="list.loading()" kind="loading"></tohfa-customer-state>
      <tohfa-customer-state *ngIf="!list.loading() && list.error() !== null" kind="error" [message]="list.error()" (retry)="list.load()"></tohfa-customer-state>
      <ng-container *ngIf="!list.loading() && list.error() === null">
        <tohfa-customer-state
          *ngIf="rows().length === 0"
          kind="empty"
          icon="receipt_long"
          [title]="list.items().length === 0 ? s.EMPTY : d.EMPTY_FILTERED"
        ></tohfa-customer-state>
        <div *ngIf="rows().length > 0" class="row-list">
          <article *ngFor="let o of rows(); trackBy: trackById" class="row-card static">
            <span class="row-top">
              <span class="row-title">{{ o.orderNumber }}</span>
              <span class="badge" [ngClass]="'tone-' + o.tone">{{ o.statusLabel }}</span>
            </span>
            <span class="row-meta">{{ o.placedLabel }} · {{ o.itemsLabel }}</span>
            <span *ngIf="o.invoiceLabel" class="row-meta">{{ o.invoiceLabel }}</span>
            <span class="row-top">
              <span class="row-body">{{ o.channelLabel }}</span>
              <span><span class="row-meta">{{ o.paymentStatusLabel }}</span>&nbsp; <span class="row-amount">{{ o.amountLabel }}</span></span>
            </span>
          </article>
        </div>
        <div *ngIf="list.hasMore()" class="load-more">
          <button type="button" class="btn btn-outline" [disabled]="list.loadingMore()" (click)="list.loadMore()">
            {{ list.loadingMore() ? a.LOADING : d.LOAD_MORE }}
          </button>
        </div>
        <p *ngIf="list.loadMoreError() !== null" class="inline-error" role="alert">{{ list.loadMoreError() }}</p>
      </ng-container>
    </ng-container>
  `,
})
export class CustomerOrdersComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  readonly canView = inject(RbacService).can(CUSTOMER_PURCHASES_PERMISSION);

  @Input({ required: true }) customerId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();

  readonly s = ORDERS_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly tabs = ORDER_TABS;
  readonly tab = signal<OrderTab>('All');
  readonly query = signal('');

  readonly list = new PagedList<AdminCustomerOrderDto, CustomerOrderRow>(
    (cursor) => this.customers.orders(this.customerId, { cursor }),
    (dto) => toCustomerOrderRow(dto, new Date()),
    (r) => r.id,
    inject(DestroyRef),
  );
  readonly rows = computed(() => filterOrders(this.list.items(), this.tab(), this.query()));

  ngOnInit(): void {
    if (this.canView) this.list.load();
  }

  trackById(_: number, r: CustomerOrderRow): string {
    return r.id;
  }
}
