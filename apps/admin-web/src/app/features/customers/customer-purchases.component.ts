/**
 * Purchase History (view `purchase_history`), aligned with mobile PurchaseHistoryScreen.
 *
 * GET /admin/customers/{id}/purchases (customer.purchase_history.view): one row per purchased
 * order LINE, farm-anonymous (BR-16, BR-90), cursor paged. Search (product or order number) runs
 * on what is loaded. The three stat tiles are the dash (no purchase summary endpoint) and the
 * filter button is inert, both as on mobile.
 *
 * A row does not navigate: mobile opens its order detail, and the web has no order detail screen.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, EventEmitter, Input, type OnInit, Output, computed, inject, signal } from '@angular/core';
import { RbacService } from '../../core/rbac.service';
import { CustomerPageHeaderComponent, CustomerStateComponent } from './customers-parts.component';
import { PagedList } from './customers-paging';
import { CUSTOMER_PURCHASES_PERMISSION, filterPurchases, toPurchaseRow, type AdminCustomerPurchaseDto, type PurchaseRow } from './customers.logic';
import { CustomersService } from './customers.service';
import { ASYNC_STRINGS, DASH, DETAIL_STRINGS, ERROR_STRINGS, PURCHASES_STRINGS } from './customers.strings';

@Component({
  selector: 'tohfa-customer-purchases',
  standalone: true,
  imports: [CommonModule, CustomerPageHeaderComponent, CustomerStateComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./customers-shared.css'],
  template: `
    <tohfa-customer-page-header [title]="s.TITLE" [subtitle]="customerName" icon="history" backText="Back to Customer" (back)="back.emit()">
      <button type="button" class="icon-btn" disabled [attr.aria-label]="s.FILTER_A11Y" [title]="s.FILTER_A11Y">
        <span class="material-symbols-outlined" aria-hidden="true">tune</span>
      </button>
    </tohfa-customer-page-header>

    <div class="stat-tiles">
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.total }}</span></div>
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.purchases }}</span></div>
      <div class="stat-tile"><span class="stat-value">{{ dash }}</span><span class="stat-label">{{ s.KPI.last }}</span></div>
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
          icon="shopping_bag"
          [title]="list.items().length === 0 ? s.EMPTY : d.EMPTY_FILTERED"
        ></tohfa-customer-state>
        <div *ngIf="rows().length > 0" class="row-list">
          <article *ngFor="let p of rows(); trackBy: trackByKey" class="row-card static">
            <span class="row-top">
              <span class="row-title">{{ p.orderNumber }}</span>
              <span class="row-meta">{{ p.channelLabel }}</span>
            </span>
            <span class="row-meta">{{ p.purchasedLabel }}</span>
            <span class="row-top">
              <span>
                <span class="row-body">{{ p.lineLabel }}</span><br />
                <span class="row-meta">{{ p.qtyDetail }}</span>
              </span>
              <span class="row-amount">{{ p.amountLabel }}</span>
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
export class CustomerPurchasesComponent implements OnInit {
  private readonly customers = inject(CustomersService);
  readonly canView = inject(RbacService).can(CUSTOMER_PURCHASES_PERMISSION);

  @Input({ required: true }) customerId = '';
  @Input() customerName: string | null = null;
  @Output() readonly back = new EventEmitter<void>();

  readonly s = PURCHASES_STRINGS;
  readonly d = DETAIL_STRINGS;
  readonly a = ASYNC_STRINGS;
  readonly dash = DASH;
  readonly forbidden = ERROR_STRINGS['FORBIDDEN']!;
  readonly query = signal('');

  readonly list = new PagedList<AdminCustomerPurchaseDto, PurchaseRow>(
    (cursor) => this.customers.purchases(this.customerId, { cursor }),
    (dto) => toPurchaseRow(dto, new Date()),
    (r) => r.key,
    inject(DestroyRef),
  );
  readonly rows = computed(() => filterPurchases(this.list.items(), this.query()));

  ngOnInit(): void {
    if (this.canView) this.list.load();
  }

  trackByKey(i: number, r: PurchaseRow): string {
    return `${i}:${r.key}`;
  }
}
