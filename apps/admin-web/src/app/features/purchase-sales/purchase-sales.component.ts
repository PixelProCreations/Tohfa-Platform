/**
 * Purchase & Sales Orders (`/purchases`), aligned with the Super Admin mobile module (Dev:
 * apps/mobile/src/roles/admin/screens/sales). Views, chosen by `?view=` and `?id=`:
 *
 *   orders        GET /admin/purchase-orders | GET /admin/orders (+ /summary for the Sales figures)
 *   po_detail     GET /admin/purchase-orders/{id}
 *   gr_detail     the goods receipts of that same purchase order
 *   po_payout     that same purchase order; the payout actions are disabled, as on mobile, because
 *                 the response carries no payout id
 *   order_detail  GET /admin/orders/{id}, and GET /invoices/{id}/download for the PDF; its actions
 *                 (pack, pickup, cancel, ...) are in order-actions.component.ts
 *
 * A field the API does not send shows the dash. The Sales views need `order.list.view_all`, the
 * Purchase views `purchase.order.view`; either one opens the screen.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, type OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, debounceTime, type Observable, type Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { TohfaKpiCardComponent } from '../../shared/tohfa-kpi-card.component';
import { SEARCH_DEBOUNCE_MS, errorMessage } from '../customers/customers.logic';
import { PagedList } from '../customers/customers-paging';
import { CustomersService } from '../customers/customers.service';
import {
  PURCHASE_STATUS_OPTIONS,
  SALES_CHANNEL_CHIPS,
  SALES_STATUS_OPTIONS,
  hasPayoutView,
  isDateRangeValid,
  pickReceipt,
  purchaseActivity,
  salesKpis,
  tabFromParam,
  toneClass,
  warehouseName,
  type ActivityEntry,
  type ChannelChip,
  type OrderSummaryCounts,
  type OrdersTab,
} from './purchase-sales-view.logic';
import {
  DASH,
  FINANCE_MODULE_PERMISSION,
  INVOICE_VIEW_PERMISSION,
  ORDER_LIST_PERMISSION,
  PURCHASE_ORDERS_PAGE_LIMIT,
  PURCHASE_ORDER_VIEW_PERMISSION,
  SALES_ORDERS_PAGE_LIMIT,
  channelLabel,
  purchaseStatusView,
  salesStatusView,
  searchParam,
  type OrderListStatus,
  type PurchaseOrderDetail,
  type PurchaseOrderRow,
  type PurchaseOrderStatus,
  type SalesOrderDetail,
  type SalesOrderRow,
} from './purchase-sales.logic';
import { OrderActionsComponent } from './order-actions.component';
import { PurchaseSalesService } from './purchase-sales.service';
import { PS_STRINGS } from './purchase-sales.strings';

export type PurchaseSalesView = 'orders' | 'po_detail' | 'gr_detail' | 'po_payout' | 'order_detail';

interface SpecRow {
  icon: string;
  label: string;
  value: string;
}

/** One record by id: loading, error with retry, and a newer id cancels the older request. */
class DetailLoader<T> {
  readonly data = signal<T | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** A quiet re-read that keeps the shown record, and whether the last one failed. */
  readonly refreshing = signal(false);
  readonly refreshFailed = signal(false);
  private id: string | null = null;
  private sub: Subscription | undefined;

  constructor(
    private readonly fetch: (id: string) => Observable<T>,
    destroyRef: DestroyRef,
  ) {
    destroyRef.onDestroy(() => this.sub?.unsubscribe());
  }

  /** The PO, receipt and payout views share one order, so moving between them does not refetch it. */
  open(id: string): void {
    if (id === this.id && (this.loading() || this.data() !== null)) return;
    this.id = id;
    this.retry();
  }

  retry(): void {
    if (this.id === null) return;
    this.sub?.unsubscribe();
    this.data.set(null);
    this.error.set(null);
    this.refreshing.set(false);
    this.refreshFailed.set(false);
    this.loading.set(true);
    this.sub = this.fetch(this.id).subscribe({
      next: (value) => {
        this.data.set(value);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.error.set(errorMessage(err));
        this.loading.set(false);
      },
    });
  }

  refresh(): void {
    if (this.id === null || this.loading()) return;
    this.sub?.unsubscribe();
    this.refreshing.set(true);
    this.sub = this.fetch(this.id).subscribe({
      next: (value) => {
        this.data.set(value);
        this.refreshing.set(false);
        this.refreshFailed.set(false);
      },
      error: () => {
        this.refreshing.set(false);
        this.refreshFailed.set(true);
      },
    });
  }
}

@Component({
  selector: 'tohfa-purchase-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, TohfaKpiCardComponent, OrderActionsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="purchase-sales-container">
      <ng-template #stateBlock let-loading="loading" let-error="error" let-retry="retry">
        <div *ngIf="loading" class="ps-state" role="status">
          <span class="material-symbols-outlined" aria-hidden="true">hourglass_empty</span>
          <p class="ps-state-text">{{ s.LOADING }}</p>
        </div>
        <div *ngIf="!loading && error" class="ps-state ps-state-error" role="alert">
          <span class="material-symbols-outlined" aria-hidden="true">error</span>
          <p class="ps-state-title">{{ s.ERROR_TITLE }}</p>
          <p class="ps-state-text">{{ error }}</p>
          <button type="button" class="btn-confirm-orange" (click)="retry()">{{ s.RETRY }}</button>
        </div>
      </ng-template>

      <ng-template #noAccess let-text>
        <div class="ps-state" role="status">
          <span class="material-symbols-outlined" aria-hidden="true">lock</span>
          <p class="ps-state-title">{{ s.NO_ACCESS_TITLE }}</p>
          <p class="ps-state-text">{{ text }}</p>
        </div>
      </ng-template>

      <ng-template #specRows let-rows>
        <div class="po-spec-rows-list">
          <div *ngFor="let row of rows" class="po-spec-row">
            <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">{{ row.icon }}</span></div>
            <span class="spec-label">{{ row.label }}</span>
            <span class="spec-value font-bold">{{ row.value }}</span>
          </div>
        </div>
      </ng-template>

      <!-- VIEW: ORDERS LIST -->
      <div *ngIf="currentView() === 'orders'" class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
            </div>
            <div>
              <h1 class="page-title">{{ s.TITLE }}</h1>
              <p class="page-subtitle">{{ s.SUBTITLE }}</p>
            </div>
          </div>
          <div class="header-right">
            <button class="back-link-btn" type="button" (click)="goToDashboard()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>{{ s.BACK_TO_DASHBOARD }}</span>
            </button>
          </div>
        </header>

        <ng-container *ngIf="!canViewPurchases() && !canViewSales()">
          <ng-container *ngTemplateOutlet="noAccess; context: { $implicit: s.NO_ACCESS_PURCHASE }"></ng-container>
        </ng-container>

        <ng-container *ngIf="canViewPurchases() || canViewSales()">
          <section *ngIf="canViewSales()" class="orders-kpis-grid">
            <tohfa-kpi-card
              *ngFor="let k of kpis()"
              [label]="k.label"
              [value]="k.value"
              [icon]="kpiIcon(k.status)"
              [tone]="k.status === 'DELIVERED' ? 'ok' : k.status === null ? 'purple' : 'info'"
              layout="horizontal"
              [clickable]="true"
              [active]="tab() === 'Sales' && salesStatus() === (k.status ?? '')"
              (cardClick)="openSalesKpi(k.status)"
            ></tohfa-kpi-card>
          </section>

          <div class="orders-tab-pills" role="tablist">
            <button *ngIf="canViewPurchases()" type="button" role="tab" class="tab-pill" [class.active]="tab() === 'Purchase'" [attr.aria-selected]="tab() === 'Purchase'" (click)="selectTab('Purchase')">
              {{ s.TAB_PURCHASE }}
            </button>
            <button *ngIf="canViewSales()" type="button" role="tab" class="tab-pill" [class.active]="tab() === 'Sales'" [attr.aria-selected]="tab() === 'Sales'" (click)="selectTab('Sales')">
              {{ s.TAB_SALES }}
            </button>
          </div>

          <div class="orders-filter-toolbar-card">
            <div class="filter-search-box">
              <span class="material-symbols-outlined search-icon-svg" aria-hidden="true">search</span>
              <input
                type="search"
                class="filter-search-input"
                autocomplete="off"
                [attr.aria-label]="searchPlaceholder()"
                [placeholder]="searchPlaceholder()"
                [ngModel]="search()"
                (ngModelChange)="onSearch($event)"
              />
            </div>

            <div *ngIf="tab() === 'Sales'" class="orders-tab-pills ps-chips" role="group" [attr.aria-label]="s.COL.CHANNEL">
              <button *ngFor="let c of channelChips" type="button" class="tab-pill" [class.active]="channel() === c" [attr.aria-pressed]="channel() === c" (click)="selectChannel(c)">
                {{ chipLabel(c) }}
              </button>
            </div>

            <div class="filter-controls-row">
              <div class="filter-control-item">
                <label class="filter-lbl" for="ps-status">{{ s.FILTER_STATUS }}</label>
                <div class="select-wrapper">
                  <select *ngIf="tab() === 'Purchase'" id="ps-status" class="filter-select-input" [ngModel]="purchaseStatus()" (ngModelChange)="purchaseStatus.set($event)">
                    <option value="">{{ s.ALL_STATUS }}</option>
                    <option *ngFor="let st of purchaseStatuses" [value]="st">{{ purchaseStatusLabel(st) }}</option>
                  </select>
                  <select *ngIf="tab() === 'Sales'" id="ps-status" class="filter-select-input" [ngModel]="salesStatus()" (ngModelChange)="salesStatus.set($event)">
                    <option value="">{{ s.ALL_STATUS }}</option>
                    <option *ngFor="let st of salesStatuses" [value]="st">{{ salesStatusLabel(st) }}</option>
                  </select>
                  <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
                </div>
              </div>

              <div class="filter-control-item">
                <label class="filter-lbl" for="ps-warehouse">{{ s.FILTER_WAREHOUSE }}</label>
                <div class="select-wrapper">
                  <select id="ps-warehouse" class="filter-select-input" [disabled]="warehousesFailed()" [ngModel]="warehouseId()" (ngModelChange)="warehouseId.set($event)">
                    <option value="">{{ s.ALL_WAREHOUSES }}</option>
                    <option *ngFor="let w of warehouses()" [value]="w.id">{{ w.name }}</option>
                  </select>
                  <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
                </div>
              </div>

              <ng-container *ngIf="tab() === 'Purchase'">
                <div class="filter-control-item">
                  <label class="filter-lbl" for="ps-from">{{ s.FILTER_FROM }}</label>
                  <input id="ps-from" type="date" class="filter-select-input ps-date" [ngModel]="fromDate()" (ngModelChange)="fromDate.set($event ?? '')" />
                </div>
                <div class="filter-control-item">
                  <label class="filter-lbl" for="ps-to">{{ s.FILTER_TO }}</label>
                  <input id="ps-to" type="date" class="filter-select-input ps-date" [ngModel]="toDate()" (ngModelChange)="toDate.set($event ?? '')" />
                </div>
              </ng-container>

              <div *ngIf="tab() === 'Sales'" class="filter-control-item">
                <label class="filter-lbl" for="ps-delivery">{{ s.FILTER_DELIVERY_DATE }}</label>
                <input id="ps-delivery" type="date" class="filter-select-input ps-date" [ngModel]="deliveryDate()" (ngModelChange)="deliveryDate.set($event ?? '')" />
              </div>

              <div class="filter-btn-group">
                <button type="button" class="btn-apply-filters" [disabled]="!rangeValid()" (click)="reload()">
                  <span class="material-symbols-outlined btn-icon" aria-hidden="true">filter_list</span>
                  <span>{{ s.APPLY }}</span>
                </button>
                <button type="button" class="btn-reset-filters" (click)="resetFilters()">
                  <span class="material-symbols-outlined btn-icon" aria-hidden="true">restart_alt</span>
                  <span>{{ s.RESET }}</span>
                </button>
              </div>
            </div>
            <p *ngIf="!rangeValid()" class="ps-inline-error" role="alert">{{ s.RANGE_INVALID }}</p>
            <p *ngIf="warehousesFailed()" class="ps-note">{{ s.WAREHOUSES_FAILED }}</p>
          </div>

          <div class="orders-info-banner">
            <span class="material-symbols-outlined info-circle-icon" aria-hidden="true">info</span>
            <span>{{ s.BANNER }}</span>
          </div>

          <ng-container *ngTemplateOutlet="stateBlock; context: { loading: list().loading(), error: list().error(), retry: reload }"></ng-container>

          <ng-container *ngIf="!list().loading() && list().error() === null">
            <div *ngIf="list().items().length === 0" class="ps-state" role="status">
              <span class="material-symbols-outlined" aria-hidden="true">search_off</span>
              <p class="ps-state-title">{{ tab() === 'Purchase' ? s.EMPTY_PURCHASE : s.EMPTY_SALES }}</p>
            </div>

            <div *ngIf="list().items().length > 0" class="orders-table-card">
              <div class="table-responsive">
                <table *ngIf="tab() === 'Purchase'" class="tohfa-table orders-main-table">
                  <thead>
                    <tr>
                      <th>{{ s.COL.ORDER_ID }}</th>
                      <th>{{ s.COL.FARMER }}</th>
                      <th>{{ s.COL.PRODUCT }}</th>
                      <th>{{ s.COL.QUANTITY }}</th>
                      <th>{{ s.COL.UNIT_PRICE }}</th>
                      <th>{{ s.COL.TOTAL }}</th>
                      <th>{{ s.COL.WAREHOUSE }}</th>
                      <th>{{ s.COL.DATE }}</th>
                      <th>{{ s.COL.RECEIPT }}</th>
                      <th>{{ s.COL.STATUS }}</th>
                      <th class="text-right">{{ s.COL.ACTIONS }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let po of purchases.items(); trackBy: byId">
                      <td class="cell-id" (click)="navigateTo('po_detail', po.id)">{{ po.poNumber }}</td>
                      <td class="cell-party">{{ po.farmerName }}</td>
                      <td>{{ po.produce }}</td>
                      <td>{{ po.quantityLabel }}</td>
                      <td class="cell-unit-price">{{ po.pricePerKgLabel }}</td>
                      <td class="cell-total">{{ po.totalLabel }}</td>
                      <td>{{ warehouse(po.warehouseId) }}</td>
                      <td class="cell-date">{{ po.dateLabel }}</td>
                      <td>{{ po.receiptStatusLabel }}</td>
                      <td><span class="status-badge" [ngClass]="toneClass(po.tone)">{{ po.statusLabel }}</span></td>
                      <td class="text-right cell-actions-links">
                        <button type="button" class="text-link-orange" (click)="navigateTo('po_detail', po.id)">{{ s.VIEW_PO }}</button>
                        <span class="link-divider">|</span>
                        <button type="button" class="text-link-orange" (click)="navigateTo('gr_detail', po.id)">{{ s.OPEN_RECEIPT }}</button>
                        <ng-container *ngIf="hasPayoutView(po.status)">
                          <span class="link-divider">|</span>
                          <button type="button" class="text-link-orange" (click)="navigateTo('po_payout', po.id)">{{ s.VIEW_PAYOUT }}</button>
                        </ng-container>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <table *ngIf="tab() === 'Sales'" class="tohfa-table orders-main-table">
                  <thead>
                    <tr>
                      <th>{{ s.COL.ORDER_ID }}</th>
                      <th>{{ s.COL.CUSTOMER }}</th>
                      <th>{{ s.COL.CHANNEL }}</th>
                      <th>{{ s.COL.ITEMS }}</th>
                      <th>{{ s.COL.TOTAL }}</th>
                      <th>{{ s.COL.PAYMENT }}</th>
                      <th>{{ s.COL.FULFILMENT }}</th>
                      <th>{{ s.COL.WAREHOUSE }}</th>
                      <th>{{ s.COL.DATE }}</th>
                      <th>{{ s.COL.STATUS }}</th>
                      <th class="text-right">{{ s.COL.ACTIONS }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let so of sales.items(); trackBy: byId">
                      <td class="cell-id" (click)="navigateTo('order_detail', so.id)">{{ so.orderNumber }}</td>
                      <td class="cell-party">{{ so.customerName }}</td>
                      <td><span class="type-pill type-sales">{{ so.channelLabel }}</span></td>
                      <td>{{ so.itemCount ?? dash }}</td>
                      <td class="cell-total">{{ so.totalLabel }}</td>
                      <td>{{ so.paymentStatusLabel }}</td>
                      <td>
                        <div class="fulfilment-wrap">
                          <span class="material-symbols-outlined fulfilment-icon" aria-hidden="true">local_shipping</span>
                          <span>{{ so.fulfilmentLabel }}</span>
                        </div>
                      </td>
                      <td>{{ warehouse(so.warehouseId) }}</td>
                      <td class="cell-date">{{ so.placedLabel }}</td>
                      <td><span class="status-badge" [ngClass]="toneClass(so.tone)">{{ so.statusLabel }}</span></td>
                      <td class="text-right cell-actions-links">
                        <button type="button" class="text-link-orange" (click)="navigateTo('order_detail', so.id)">{{ s.VIEW_ORDER }}</button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div class="orders-pagination-bar">
                <div class="pagination-info" aria-live="polite">{{ s.SHOWN(list().items().length, list().hasMore()) }}</div>
                <div class="pagination-controls">
                  <span *ngIf="list().loadMoreError()" class="ps-inline-error" role="alert">{{ list().loadMoreError() }}</span>
                  <button *ngIf="list().hasMore()" type="button" class="page-nav-btn" [disabled]="list().loadingMore()" (click)="list().loadMore()">
                    {{ list().loadingMore() ? s.LOADING : s.LOAD_MORE }}
                  </button>
                </div>
              </div>
            </div>
          </ng-container>
        </ng-container>
      </div>

      <!-- VIEWS ON ONE PURCHASE ORDER: DETAIL, GOODS RECEIPT, PAYOUT -->
      <div *ngIf="isPurchaseView()" class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">{{ purchaseHeader().icon }}</span>
            </div>
            <div>
              <h1 class="page-title">{{ purchaseHeader().title }}<ng-container *ngIf="po.data() as d"> {{ d.poNumber }}</ng-container></h1>
              <p class="page-subtitle">{{ purchaseHeader().subtitle }}</p>
            </div>
          </div>
          <div class="header-right-actions">
            <span *ngIf="po.data() as d" class="status-badge" [ngClass]="toneClass(d.tone)">{{ d.statusLabel }}</span>
            <button *ngIf="currentView() === 'gr_detail' && orderId() as id" class="btn-outline-action" type="button" (click)="navigateTo('po_detail', id)">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">arrow_back</span> {{ s.BACK_TO_PO }}
            </button>
            <button class="btn-outline-action" type="button" (click)="backToList('Purchase')">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">arrow_back</span> {{ s.BACK_TO_PURCHASE }}
            </button>
          </div>
        </header>

        <ng-container *ngIf="!canViewPurchases()">
          <ng-container *ngTemplateOutlet="noAccess; context: { $implicit: s.NO_ACCESS_PURCHASE }"></ng-container>
        </ng-container>
        <div *ngIf="canViewPurchases() && orderId() === null" class="ps-state" role="status">
          <p class="ps-state-title">{{ s.NO_ORDER }}</p>
        </div>
        <ng-container *ngTemplateOutlet="stateBlock; context: { loading: po.loading(), error: po.error(), retry: retryPurchase }"></ng-container>

        <ng-container *ngIf="po.data() as d">
          <div *ngIf="currentView() === 'po_detail'" class="po-details-two-col-grid">
            <div class="tohfa-card">
              <h3 class="card-section-heading">{{ s.PO.CARD }} {{ d.poNumber }}</h3>
              <ng-container *ngTemplateOutlet="specRows; context: { $implicit: detailRows() }"></ng-container>
            </div>

            <div>
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.PO.ACTIVITY }}</h3>
                <div class="ps-stack">
                  <div *ngFor="let a of activity()" class="activity-green-card">
                    <div class="act-meta">
                      <span class="act-dot-green" aria-hidden="true">●</span>
                      <span class="act-time">{{ a.day }}</span>
                    </div>
                    <div class="act-desc font-bold">{{ activityText(a) }}</div>
                  </div>
                </div>
              </div>
              <div class="po-action-buttons-row ps-gap-top">
                <button class="btn-confirm-orange ps-grow" type="button" (click)="navigateTo('gr_detail', d.id)">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">inventory_2</span> {{ s.PO.OPEN_RECEIPT }}
                </button>
                <button *ngIf="hasPayoutView(d.status)" class="btn-outline-action" type="button" (click)="navigateTo('po_payout', d.id)">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">payments</span> {{ s.VIEW_PAYOUT }}
                </button>
                <button class="btn-outline-action" type="button" (click)="backToList('Purchase')">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">cancel</span> {{ s.PO.CLOSE }}
                </button>
              </div>
            </div>
          </div>

          <ng-container *ngIf="currentView() === 'gr_detail'">
            <div *ngIf="d.receipts.length > 1" class="orders-tab-pills">
              <button *ngFor="let r of d.receipts" type="button" class="tab-pill" [class.active]="receipt()?.id === r.id" (click)="receiptId.set(r.id)">{{ r.grnNumber }}</button>
            </div>

            <div class="gr-top-three-grid">
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.GR.PO_SUMMARY }}</h3>
                <ng-container *ngTemplateOutlet="specRows; context: { $implicit: receiptPoRows() }"></ng-container>
              </div>
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.GR.TITLE }}</h3>
                <p *ngIf="receipt() === null" class="ps-note">{{ s.GR.NONE }}</p>
                <ng-container *ngTemplateOutlet="specRows; context: { $implicit: receiptRows() }"></ng-container>
              </div>
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.GR.QC }}</h3>
                <div class="qc-checklist">
                  <div *ngFor="let name of s.GR.QC_ITEMS" class="qc-row">
                    <span class="qc-name font-bold">{{ name }}</span>
                    <span class="status-badge status-new">{{ dash }}</span>
                  </div>
                </div>
                <p class="ps-note">{{ s.GR.QC_NOTE }}</p>
              </div>
            </div>

            <div class="tohfa-card ps-gap-top">
              <h3 class="card-section-heading">{{ s.GR.DECISION_TITLE }}</h3>
              <div class="decision-kpi-boxes-grid">
                <div class="decision-kpi-box" [class.box-accepted]="receipt()?.status === 'ACCEPTED'">
                  <span class="d-kpi-lbl">{{ s.GR.DECISION }}</span>
                  <span class="d-kpi-val font-bold">{{ receipt()?.statusLabel ?? dash }}</span>
                </div>
                <div class="decision-kpi-box">
                  <span class="d-kpi-lbl">{{ s.GR.GROSS }}</span>
                  <span class="d-kpi-val font-bold">{{ receipt()?.grossLabel ?? dash }}</span>
                </div>
                <div class="decision-kpi-box">
                  <span class="d-kpi-lbl">{{ s.GR.ACCEPTED }}</span>
                  <span class="d-kpi-val font-bold">{{ receipt()?.acceptedLabel ?? dash }}</span>
                </div>
                <div class="decision-kpi-box">
                  <span class="d-kpi-lbl">{{ s.GR.REJECTED }}</span>
                  <span class="d-kpi-val font-bold">{{ receipt()?.rejectedLabel ?? dash }}</span>
                </div>
                <div class="decision-kpi-box">
                  <span class="d-kpi-lbl">{{ s.GR.SHORTFALL }}</span>
                  <span class="d-kpi-val font-bold">{{ receipt()?.shortfallLabel ?? dash }}</span>
                </div>
              </div>
              <div class="decision-meta-row ps-gap-top">
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.GR.REJECTION_REASON }}</span>
                  <span class="ci-val font-bold">{{ receipt()?.rejectionReason ?? dash }}</span>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.GR.SHORTFALL_NOTE }}</span>
                  <span class="ci-val font-bold">{{ receipt()?.shortfallNote ?? dash }}</span>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.GR.DECISION_BY }}</span>
                  <span class="ci-val font-bold">{{ dash }}</span>
                </div>
              </div>
            </div>

            <div class="tohfa-card ps-gap-top">
              <h3 class="card-section-heading">{{ s.GR.COUNTER_TITLE }}</h3>
              <div class="counter-offer-content-row">
                <div class="co-info-pair">
                  <div class="co-subbox">
                    <span class="ci-lbl">{{ s.GR.NEGOTIATION }}</span>
                    <span class="font-bold">{{ dash }}</span>
                  </div>
                  <div class="co-subbox">
                    <span class="ci-lbl">{{ s.GR.GR_REF }}</span>
                    <span class="font-bold">{{ receipt() === null ? dash : s.GR.GR_REF_VALUE(receipt()!.grnNumber, d.poNumber) }}</span>
                  </div>
                </div>
                <button class="btn-confirm-orange" type="button" disabled aria-describedby="ps-intimate-note">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">payments</span> {{ s.GR.INTIMATE }}
                </button>
              </div>
              <p id="ps-intimate-note" class="ps-note">{{ s.GR.INTIMATE_NOTE }}</p>
            </div>
          </ng-container>

          <ng-container *ngIf="currentView() === 'po_payout'">
            <div class="gr-top-three-grid">
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.PAYOUT.FARMER_DETAILS }}</h3>
                <ng-container *ngTemplateOutlet="specRows; context: { $implicit: payoutFarmerRows() }"></ng-container>
              </div>
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.PAYOUT.PURCHASE_DETAILS }}</h3>
                <ng-container *ngTemplateOutlet="specRows; context: { $implicit: payoutPurchaseRows() }"></ng-container>
              </div>
              <div class="tohfa-card">
                <h3 class="card-section-heading">{{ s.PAYOUT.PAYMENT_DETAILS }}</h3>
                <ng-container *ngTemplateOutlet="specRows; context: { $implicit: payoutPaymentRows }"></ng-container>
              </div>
            </div>
            <div class="tohfa-card ps-gap-top">
              <div class="po-action-buttons-row">
                <button class="btn-confirm-orange" type="button" disabled aria-describedby="ps-payout-note">{{ s.PAYOUT.INTIMATE }}</button>
                <button class="btn-outline-action" type="button" disabled aria-describedby="ps-payout-note">{{ s.PAYOUT.REJECT }}</button>
              </div>
              <p id="ps-payout-note" class="ps-note">{{ s.PAYOUT.ACTIONS_NOTE }}</p>
            </div>
          </ng-container>
        </ng-container>
      </div>

      <!-- VIEW: SALES ORDER DETAIL -->
      <div *ngIf="currentView() === 'order_detail'" class="fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <button class="btn-back-circle" type="button" [title]="s.BACK_TO_SALES" [attr.aria-label]="s.BACK_TO_SALES" (click)="backToList('Sales')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">receipt_long</span>
            </div>
            <h1 class="page-title">{{ so.data()?.orderNumber ?? s.SO.SUMMARY }}</h1>
          </div>
        </header>

        <ng-container *ngIf="!canViewSales()">
          <ng-container *ngTemplateOutlet="noAccess; context: { $implicit: s.NO_ACCESS_SALES }"></ng-container>
        </ng-container>
        <div *ngIf="canViewSales() && orderId() === null" class="ps-state" role="status">
          <p class="ps-state-title">{{ s.NO_ORDER }}</p>
        </div>
        <ng-container *ngTemplateOutlet="stateBlock; context: { loading: so.loading(), error: so.error(), retry: retrySales }"></ng-container>

        <ng-container *ngIf="so.data() as d">
          <p *ngIf="so.refreshFailed()" class="ps-inline-error" role="alert">
            {{ s.ACT.REFRESH_FAILED }}
            <button type="button" class="text-link-orange" (click)="so.refresh()">{{ s.RETRY }}</button>
          </p>
          <tohfa-order-actions
            [order]="d"
            [refreshing]="so.refreshing()"
            [warehouses]="warehouses()"
            [warehousesFailed]="warehousesFailed()"
            (attempted)="onOrderAttempted()"
          ></tohfa-order-actions>
        </ng-container>

        <div *ngIf="so.data() as d" class="ord-detail-two-col-grid">
          <div class="order-detail-left-col">
            <div class="tohfa-card ps-stack">
              <h3 class="ord-card-heading">{{ s.SO.SUMMARY }}</h3>
              <div class="ord-summary-peach-bar">
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.SO.ID }}</span>
                  <span class="ci-val font-bold">{{ d.orderNumber }}</span>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.SO.DATE }}</span>
                  <span class="ci-val font-bold">{{ d.placedLabel }}</span>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.SO.STATUS }}</span>
                  <div><span class="status-badge" [ngClass]="toneClass(d.tone)">{{ d.statusLabel }}</span></div>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.SO.CHANNEL }}</span>
                  <span class="ci-val font-bold">{{ d.channelLabel }}</span>
                </div>
              </div>
            </div>

            <div class="confirm-two-cards-grid">
              <div class="tohfa-card ps-stack">
                <h3 class="ord-card-heading">{{ s.SO.CUSTOMER }}</h3>
                <div class="ord-split-info-row">
                  <div class="ord-split-left">
                    <div class="ord-icon-square"><span class="material-symbols-outlined" aria-hidden="true">person</span></div>
                    <div class="ci-item">
                      <span class="ci-val font-bold">{{ d.buyerName }}</span>
                      <span class="ci-lbl">{{ d.buyerKind === 'WALK_IN' ? s.SO.WALK_IN : (d.buyerCode ?? dash) }}</span>
                    </div>
                  </div>
                  <div class="ord-split-right">
                    <span class="ci-lbl">{{ s.SO.PHONE }}</span>
                    <span class="ci-val font-bold">{{ d.buyerMobileMasked ?? dash }}</span>
                  </div>
                </div>
              </div>
              <div class="tohfa-card ps-stack">
                <h3 class="ord-card-heading">{{ s.SO.FULFILMENT }}</h3>
                <div class="ord-split-info-row">
                  <div class="ord-split-left">
                    <div class="ord-icon-square"><span class="material-symbols-outlined" aria-hidden="true">local_shipping</span></div>
                    <span class="ci-val font-bold">{{ d.fulfilmentLabel }}</span>
                  </div>
                  <div class="ord-split-right">
                    <span class="ci-lbl">{{ s.SO.WAREHOUSE }}</span>
                    <span class="ci-val font-bold">{{ d.warehouseName }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="tohfa-card ps-stack">
              <h3 class="ord-card-heading">{{ s.SO.ITEMS }}</h3>
              <div class="confirm-table-wrap table-responsive">
                <table class="confirm-table ord-items-table">
                  <thead>
                    <tr>
                      <th>{{ s.SO.PRODUCT }}</th>
                      <th>{{ s.COL.GRADE }}</th>
                      <th>{{ s.COL.QUANTITY }}</th>
                      <th>{{ s.COL.UNIT_PRICE }}</th>
                      <th>{{ s.COL.GST }}</th>
                      <th class="text-right">{{ s.COL.AMOUNT }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let line of d.lines">
                      <td>
                        <div class="ord-split-left">
                          <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                          <span class="font-bold">{{ line.name }}</span>
                        </div>
                      </td>
                      <td>{{ line.grade }}</td>
                      <td class="font-bold">{{ line.quantityLabel }}</td>
                      <td class="font-bold">{{ line.unitPriceLabel }}</td>
                      <td>{{ line.gstAmountLabel }} ({{ line.gstRateLabel }})</td>
                      <td class="font-bold text-right">{{ line.lineTotalLabel }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="confirm-two-cards-grid">
              <div class="tohfa-card ps-stack">
                <h3 class="ord-card-heading">{{ s.SO.AMOUNT }}</h3>
                <div class="summary-breakdown-list">
                  <div class="sb-item"><span class="sb-k">{{ s.SO.SUBTOTAL }}</span><span class="sb-v font-bold">{{ d.subtotalLabel }}</span></div>
                  <div class="sb-item"><span class="sb-k">{{ s.SO.DISCOUNT }}</span><span class="sb-v font-bold">{{ d.discountLabel }}</span></div>
                  <div class="sb-item"><span class="sb-k">{{ s.SO.GST }}</span><span class="sb-v font-bold">{{ d.gstLabel }}</span></div>
                  <div class="sb-item"><span class="sb-k">{{ s.SO.DELIVERY_FEE }}</span><span class="sb-v font-bold">{{ d.deliveryFeeLabel }}</span></div>
                  <div class="sb-item ord-amount-total-row"><span class="font-bold">{{ s.SO.TOTAL }}</span><span class="font-bold ps-amber">{{ d.totalLabel }}</span></div>
                </div>
              </div>
              <div class="tohfa-card ps-stack">
                <h3 class="ord-card-heading">{{ s.SO.INFO }}</h3>
                <div class="ord-kv-rows">
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.DELIVERY_DATE }}</span><span class="ci-val font-bold">{{ d.deliveryDateLabel }}</span></div>
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.SLOT }}</span><span class="ci-val font-bold">{{ d.deliverySlotLabel }}</span></div>
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.OTP }}</span><span class="ci-val font-bold">{{ otpText(d) }}</span></div>
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.PACKED }}</span><span class="ci-val font-bold">{{ d.packedLabel }}</span></div>
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.COMPLETED }}</span><span class="ci-val font-bold">{{ d.completedLabel }}</span></div>
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.CANCELLED }}</span><span class="ci-val font-bold">{{ d.cancelledLabel }}</span></div>
                </div>
              </div>
            </div>

            <div class="tohfa-card ps-stack">
              <h3 class="ord-card-heading">{{ s.SO.PAYMENT }}</h3>
              <div class="payment-info-flex">
                <div class="ci-item">
                  <span class="ci-lbl">{{ s.SO.PAYMENT_STATUS }}</span>
                  <span class="ci-val font-bold">{{ d.paymentStatusLabel }}</span>
                </div>
                <div class="ci-item text-right">
                  <span class="ci-lbl">{{ s.SO.PAYMENT_METHOD }}</span>
                  <span class="ci-val font-bold">{{ d.paymentMethodLabel }}</span>
                </div>
              </div>
              <p class="ps-note">{{ s.SO.FOOTNOTE }}</p>
            </div>

            <div class="tohfa-card ps-stack">
              <h3 class="ord-card-heading">{{ s.SO.TIMELINE }}</h3>
              <p *ngIf="d.timeline.length === 0" class="ps-note">{{ s.SO.NO_TIMELINE }}</p>
              <div class="vertical-timeline">
                <div *ngFor="let e of d.timeline" class="vt-item vt-item-center">
                  <div class="vt-dot-green"></div>
                  <div class="vt-content"><span class="vt-title font-bold">{{ e.toLabel }}</span></div>
                  <span class="vt-time-right">{{ e.atLabel }}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="order-detail-right-col">
            <div class="tohfa-card">
              <h3 class="ord-card-heading">{{ s.SO.SUMMARY }}</h3>
              <div class="ci-lbl">{{ s.SO.TOTAL_AMOUNT }}</div>
              <div class="hero-total-amount ps-amber">{{ d.totalLabel }}</div>
            </div>

            <div class="tohfa-card ps-stack">
              <h3 class="ord-card-heading">{{ s.SO.INVOICE }}</h3>
              <ng-container *ngIf="d.invoice as inv">
                <div class="ord-kv-rows">
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.INVOICE_NUMBER }}</span><span class="ci-val font-bold">{{ inv.invoiceNumber }}</span></div>
                  <div class="ord-kv-row"><span class="ci-lbl">{{ s.SO.INVOICE_STATUS }}</span><span class="ci-val font-bold">{{ inv.statusLabel }}</span></div>
                </div>
                <button *ngIf="canViewInvoice()" class="btn-confirm-orange" type="button" [disabled]="openingInvoice()" (click)="openInvoice(inv.id)">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">picture_as_pdf</span>
                  <span>{{ openingInvoice() ? s.SO.OPENING : s.SO.DOWNLOAD }}</span>
                </button>
              </ng-container>
              <ng-container *ngIf="d.invoice === null">
                <p class="ps-note">{{ s.SO.NO_INVOICE }}</p>
                <button *ngIf="canOpenInvoicesTab()" class="btn-outline-action" type="button" (click)="openGenerateInvoice()">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">receipt_long</span>
                  <span>{{ s.SO.GENERATE }}</span>
                </button>
              </ng-container>
              <p *ngIf="invoiceError()" class="ps-inline-error" role="alert">{{ invoiceError() }}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-height: 100%;
        background-color: var(--tohfa-page, #f7f5ee);
        font-family: 'Poppins', sans-serif;
        color: var(--tohfa-ink, #1d2420);
      }

      .purchase-sales-container {
        width: 100%;
        padding: 0 0 40px 0;
        margin: 0;
      }

      .fade-in {
        animation: fadeIn 0.18s ease-in-out;
      }

      @keyframes fadeIn {
        from {
          opacity: 0;
          transform: translateY(4px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }
      .page-top-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        margin-bottom: 20px;
      }

      .header-left {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .page-icon-badge {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-brown, #8a4e15);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .page-icon-badge .material-symbols-outlined {
        font-size: 21px;
      }

      .page-title {
        font-size: 21px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
        margin: 0;
        line-height: 1.2;
        letter-spacing: -0.015em;
      }

      .page-subtitle {
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
        margin: 3px 0 0 0;
        font-weight: 500;
      }

      .header-right {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .back-link-btn {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        color: var(--tohfa-brown, #8a4e15);
        border-radius: 10px;
        padding: 8px 14px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        transition: background-color 0.15s ease, border-color 0.15s ease;
      }

      .back-link-btn .material-symbols-outlined {
        font-size: 16px;
      }

      .back-link-btn:hover {
        background: #fbeede;
        border-color: var(--tohfa-amber, #e48932);
      }
      .table-responsive {
        overflow-x: auto;
      }

      .tohfa-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
      }

      .tohfa-table thead th {
        text-align: left;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--tohfa-slate, #5c6b63);
        padding: 11px 14px;
        border-bottom: 1px solid #f0eee4;
        background: #ffffff;
        white-space: nowrap;
      }

      .tohfa-table thead th.text-right {
        text-align: right;
      }

      .tohfa-table tbody td {
        padding: 12px 14px;
        border-bottom: 1px solid #f0eee4;
        color: #1d2420;
        vertical-align: middle;
        white-space: nowrap;
      }

      .tohfa-table tbody tr:last-child td {
        border-bottom: none;
      }

      .cell-id {
        font-weight: 700;
        color: var(--tohfa-brown, #8a4e15);
        cursor: pointer;
      }

      .cell-id:hover {
        text-decoration: underline;
      }

      .cell-party {
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .cell-total{
        font-weight: 700;
        color: #1d2420;
      }

      .cell-date {
        font-size: 11.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .type-pill {
        display: inline-block;
        padding: 3px 9px;
        border-radius: 5px;
        font-size: 10.5px;
        font-weight: 600;
      }

      .type-pill.type-sales {
        background: #f0e9fb;
        color: #6b4fa0;
        border: 1px solid #dcd3f5;
      }

      .status-badge {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
      }

      .status-completed{
        background: #e6f5ed;
        color: #1e8e5a;
        border: 1px solid #bfe4cf;
      }

      .status-ready {
        background: #e4edf5;
        color: #2c6fb0;
        border: 1px solid #d7e8f5;
      }

      .status-new {
        background: #f0eee4;
        color: #5c6b63;
        border: 1px solid #e4e0d3;
      }

      .status-pending-packing {
        background: #fdf3dc;
        color: #b45309;
        border: 1px solid #f6d9b3;
      }

      .status-cancelled {
        background: #fdecec;
        color: #b3261e;
        border: 1px solid #f3c1c1;
      }

      .pagination-info {
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .pagination-controls {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .page-nav-btn {
        padding: 6px 12px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .page-nav-btn:hover:not(:disabled) {
        background: #faf5ee;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-amber-active, #a8610f);
      }

      .page-nav-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .orders-kpis-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 14px;
        margin-bottom: 20px;
      }

      .orders-tab-pills {
        display: flex;
        gap: 10px;
        margin-bottom: 16px;
      }

      .orders-tab-pills .tab-pill {
        padding: 8px 18px;
        border-radius: 20px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .orders-tab-pills .tab-pill:hover {
        background: #faf7f0;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-ink, #1d2420);
      }

      .orders-tab-pills .tab-pill.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border-color: var(--tohfa-amber, #e48932);
      }

      .orders-filter-toolbar-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        padding: 16px 20px;
        margin-bottom: 16px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .filter-search-box {
        position: relative;
        width: 100%;
      }

      .search-icon-svg {
        position: absolute;
        left: 14px;
        top: 50%;
        transform: translateY(-50%);
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .filter-search-input {
        width: 100%;
        padding: 10px 14px 10px 40px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        background: #fafaf7;
        outline: none;
        box-sizing: border-box;
      }

      .filter-search-input:focus {
        border-color: var(--tohfa-amber, #e48932);
        background: #ffffff;
      }

      .filter-controls-row {
        display: flex;
        align-items: flex-end;
        gap: 12px;
        flex-wrap: wrap;
      }

      .filter-control-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        flex: 1;
        min-width: 130px;
      }

      .filter-lbl {
        font-size: 10.5px;
        font-weight: 700;
        color: var(--tohfa-slate, #5c6b63);
        text-transform: uppercase;
        letter-spacing: 0.4px;
      }

      .select-wrapper {
        position: relative;
        width: 100%;
      }

      .filter-select-input {
        width: 100%;
        appearance: none;
        -webkit-appearance: none;
        padding: 8px 32px 8px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 13px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        height: 38px;
        cursor: pointer;
        outline: none;
        box-sizing: border-box;
      }

      .filter-select-input:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .select-chevron {
        position: absolute;
        right: 9px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .filter-btn-group {
        display: flex;
        align-items: center;
        gap: 10px;
        margin-left: auto;
      }

      .btn-apply-filters {
        height: 38px;
        padding: 0 18px;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 9px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-apply-filters:hover {
        background: var(--tohfa-amber-hover, #c97420);
      }

      .btn-apply-filters .btn-icon,
      .btn-reset-filters .btn-icon {
        font-size: 16px;
      }

      .btn-reset-filters {
        height: 38px;
        padding: 0 16px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-reset-filters:hover {
        background: #faf9f5;
        border-color: #d6d1c4;
      }

      .orders-info-banner {
        background: #faf5ee;
        border: 1px solid #ebe5d8;
        border-radius: 12px;
        padding: 12px 18px;
        margin-bottom: 18px;
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 13px;
        color: #4a3e31;
      }

      .orders-info-banner .info-circle-icon {
        font-size: 18px;
        color: #a35817;
        flex-shrink: 0;
      }

      .orders-table-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 14px;
        overflow: hidden;
        margin-bottom: 24px;
      }

      .orders-main-table {
        width: 100%;
        border-collapse: collapse;
      }

      .orders-main-table thead tr {
        background: #faf3eb;
      }

      .orders-main-table thead tr th {
        background: #faf3eb;
        padding: 12px 16px;
        font-size: 10.5px;
        font-weight: 700;
        color: #695b4c;
        text-transform: uppercase;
        letter-spacing: 0.5px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .orders-main-table tbody tr {
        border-bottom: 1px solid #f0eee7;
      }

      .orders-main-table tbody tr:hover {
        background: #faf9f5;
      }

      .orders-main-table tbody tr td {
        padding: 14px 16px;
        font-size: 13px;
      }

      .fulfilment-wrap {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--tohfa-slate, #5c6b63);
        font-size: 12px;
      }

      .fulfilment-icon {
        font-size: 16px;
        color: var(--tohfa-brown, #8a4e15);
      }

      .cell-unit-price {
        color: var(--tohfa-slate, #5c6b63);
      }

      .cell-actions-links {
        text-align: right;
        white-space: nowrap;
      }

      .text-link-orange {
        background: transparent;
        border: none;
        color: var(--tohfa-amber-active, #a8610f);
        font-weight: 600;
        cursor: pointer;
        padding: 2px 6px;
        font-size: 12.5px;
        border-radius: 4px;
      }

      .text-link-orange:hover {
        background: #fbeede;
        text-decoration: underline;
      }

      .link-divider {
        color: #d6d1c4;
        margin: 0 2px;
      }

      .orders-pagination-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 20px;
        border-top: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
      }

      @media (max-width: 1280px) {

        .orders-kpis-grid {
          grid-template-columns: repeat(3, 1fr);
        }

      }

      .prod-thumb-dashed {
        width: 28px;
        height: 28px;
        border: 1px dashed #d6d1c4;
        border-radius: 6px;
        background: #faf9f5;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: #8a4e15;
      }

      .prod-thumb-dashed .material-symbols-outlined {
        font-size: 15px;
      }

      .btn-confirm-orange {
        background: #e48932;
        color: #ffffff;
        border: none;
        border-radius: 9px;
        padding: 9px 20px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
      }

      .btn-confirm-orange:hover {
        background: #c97420;
      }

      .confirm-two-cards-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
      }

      .confirm-table-wrap {
        border: 1px solid #e4e0d3;
        border-radius: 10px;
        overflow: hidden;
        background: #ffffff;
      }

      .confirm-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 13px;
      }

      .confirm-table th {
        background: #faf3eb;
        color: #7a8981;
        font-weight: 600;
        padding: 10px 14px;
        text-align: left;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        border-bottom: 1px solid #e4e0d3;
      }

      .confirm-table td {
        padding: 12px 14px;
        border-bottom: 1px solid #f2eee6;
        color: #1d2420;
      }

      .confirm-table tr:last-child td {
        border-bottom: none;
      }

      .vt-time-right {
        margin-left: auto;
        font-size: 12px;
        color: #7a8981;
        font-weight: 600;
      }

      .tohfa-card {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 14px;
        padding: 20px 22px;
      }

      .card-section-heading {
        font-size: 15px;
        font-weight: 700;
        color: #1d2420;
        margin: 0 0 16px 0;
      }

      .payment-info-flex {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .summary-breakdown-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .sb-item {
        display: flex;
        justify-content: space-between;
        align-items: center;
        font-size: 13px;
      }

      .sb-k {
        color: #5c6b63;
      }

      .sb-v {
        color: #1d2420;
      }

      .vertical-timeline {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .vt-item {
        display: flex;
        align-items: flex-start;
        gap: 12px;
      }

      .vt-content {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .vt-title {
        font-size: 13px;
        color: #1d2420;
      }

      .btn-back-circle {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: #ffffff;
        border: 1px solid #e4e0d3;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        color: #1d2420;
        flex-shrink: 0;
        transition: background-color 0.15s ease, border-color 0.15s ease;
      }

      .btn-back-circle .material-symbols-outlined {
        font-size: 18px;
      }

      .btn-back-circle:hover {
        background: #fbeede;
        border-color: #e48932;
        color: #8a4e15;
      }

      .header-right-actions {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .btn-outline-action {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        padding: 8px 16px;
        font-size: 13px;
        font-weight: 600;
        color: #1d2420;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-outline-action:hover {
        background: #fbf9f4;
      }
      .po-details-two-col-grid {
        display: grid;
        grid-template-columns: 2fr 1fr;
        gap: 20px;
      }

      .po-spec-rows-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .ord-detail-two-col-grid {
        display: grid;
        grid-template-columns: 2fr 1fr;
        gap: 18px;
        align-items: start;
      }

      .order-detail-left-col,
      .order-detail-right-col {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .ord-card-heading {
        font-size: 14px;
        font-weight: 700;
        color: #5c3410;
        margin: 0;
      }

      .ord-summary-peach-bar {
        background: #faf0e4;
        border: 1px solid #f4dec4;
        border-radius: 10px;
        padding: 14px 18px;
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 14px;
      }

      .ord-split-info-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }

      .ord-split-left {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .ord-icon-square {
        width: 34px;
        height: 34px;
        border-radius: 8px;
        background: #fbeede;
        color: #8a4e15;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .ord-icon-square .material-symbols-outlined {
        font-size: 18px;
      }

      .ord-split-right {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        text-align: right;
      }

      .ord-items-table thead th {
        background: #faf3eb;
        color: #695b4c;
      }

      .ord-amount-total-row {
        border-top: 1px solid #f0eee4;
        padding-top: 10px;
        margin-top: 4px;
      }

      .ord-kv-rows {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .ord-kv-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-size: 13px;
      }

      .vt-item-center {
        align-items: center;
      }

      .vt-dot-green {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #1e8e5a;
        flex-shrink: 0;
      }

            .po-spec-row {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 4px 0;
      }

      .spec-icon-box {
        width: 28px;
        height: 28px;
        border-radius: 6px;
        background: #f5f0e6;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        flex-shrink: 0;
      }

      .spec-label {
        font-size: 13px;
        color: #7a8981;
        min-width: 170px;
      }

      .spec-value {
        font-size: 13px;
        color: #1d2420;
      }

      .activity-green-card {
        background: #eaf7ee;
        border: 1px solid #c6ecd0;
        border-radius: 10px;
        padding: 14px 16px;
      }

      .act-meta {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .act-dot-green {
        color: #1e7e34;
        font-size: 12px;
      }

      .act-time {
        font-size: 12px;
        color: #1e7e34;
        font-weight: 600;
      }

      .act-desc {
        font-size: 13px;
        color: #1d2420;
        margin-top: 6px;
      }

      .po-action-buttons-row {
        display: flex;
        gap: 10px;
      }
      .gr-top-three-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 20px;
      }

      .qc-checklist {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .qc-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 6px 0;
        border-bottom: 1px solid #f5f2ea;
      }

      .qc-row:last-child {
        border-bottom: none;
      }

      .po-spec-row {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 7px 0;
        border-bottom: 1px solid #f4f1ea;
      }

      .po-spec-row:last-child {
        border-bottom: none;
      }

      .spec-icon-box .material-symbols-outlined {
        font-size: 16px;
        color: #8a4e15;
      }

      .spec-value {
        margin-left: auto;
        text-align: right;
        font-size: 13px;
        color: #1d2420;
      }

      .btn-outline-action,
      .btn-confirm-orange {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
      }

      .btn-mat-ico {
        font-size: 16px;
      }

      .qc-name {
        font-size: 13px;
        color: #1d2420;
      }

      .decision-kpi-boxes-grid {
        display: grid;
        grid-template-columns: repeat(5, 1fr);
        gap: 12px;
      }

      .decision-kpi-box {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 10px;
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .decision-kpi-box.box-accepted {
        background: #eaf7ee;
        border-color: #c6ecd0;
      }

      .decision-kpi-box.box-accepted .d-kpi-val {
        color: #1e7e34;
      }

      .d-kpi-lbl {
        font-size: 11px;
        color: #7a8981;
      }

      .d-kpi-val {
        font-size: 16px;
        color: #1d2420;
      }

      .decision-meta-row {
        display: flex;
        gap: 32px;
      }

      .counter-offer-content-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 20px;
      }

      .co-info-pair {
        display: flex;
        gap: 24px;
      }

      .co-subbox {
        background: #fbf9f4;
        border: 1px solid #e8e3d5;
        border-radius: 8px;
        padding: 10px 18px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      @media (max-width: 1200px) {

      .po-details-two-col-grid,
        .gr-top-three-grid,
        .decision-kpi-boxes-grid {
          grid-template-columns: 1fr;
        }

      }

      @media (max-width: 768px) {
        .purchase-sales-container {
          padding: 0 0 64px 0;
        }

      }
      .ps-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-8);
        padding: var(--space-28) var(--space-16);
        text-align: center;
        background: var(--tohfa-surface);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-card);
        color: var(--tohfa-slate);
      }

      .ps-state-title {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
      }

      .ps-state-text {
        margin: 0;
        font-size: var(--fs-dense);
      }

      .ps-state-error .material-symbols-outlined,
      .ps-inline-error {
        color: var(--err);
      }

      .ps-inline-error,
      .ps-note {
        margin: 0;
        font-size: var(--fs-dense);
      }

      .ps-note {
        color: var(--tohfa-slate);
        margin-top: var(--space-8);
      }

      .ps-chips {
        flex-wrap: wrap;
        margin-bottom: 0;
      }

      .ps-date {
        appearance: auto;
        -webkit-appearance: auto;
        padding-right: var(--space-8);
      }

      .ps-stack {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }

      .ps-gap-top {
        margin-top: var(--space-16);
      }

      .ps-grow {
        flex: 1;
      }

      .ps-amber {
        color: var(--tohfa-amber);
      }

      .hero-total-amount {
        font-size: 26px;
        font-weight: 800;
      }

      .font-bold {
        font-weight: var(--fw-bold);
      }

      .text-right {
        text-align: right;
      }

      .ci-item {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .ci-lbl {
        font-size: 12px;
        color: var(--tohfa-slate);
      }

      .ci-val {
        font-size: 13px;
        color: var(--tohfa-ink);
      }

      .confirm-table th.text-right {
        text-align: right;
      }

      button:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
    `,
  ],
})
export class PurchaseSalesComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly rbac = inject(RbacService);
  private readonly api = inject(PurchaseSalesService);
  private readonly customers = inject(CustomersService);
  private readonly destroyRef = inject(DestroyRef);

  readonly s = PS_STRINGS;
  readonly dash = DASH;
  readonly purchaseStatuses = PURCHASE_STATUS_OPTIONS;
  readonly salesStatuses = SALES_STATUS_OPTIONS;
  readonly channelChips = SALES_CHANNEL_CHIPS;
  readonly toneClass = toneClass;
  readonly hasPayoutView = hasPayoutView;

  readonly canViewPurchases = computed(() => this.rbac.can(PURCHASE_ORDER_VIEW_PERMISSION));
  /** Mobile gates the Sales tab on `order.list.view_all`; the route opens with either code. */
  readonly canViewSales = computed(() => this.rbac.can(ORDER_LIST_PERMISSION));
  readonly canViewInvoice = computed(() => this.rbac.can(INVOICE_VIEW_PERMISSION));
  /** The button leaves for the finance module, whose route needs its own code too. */
  readonly canOpenInvoicesTab = computed(() => this.canViewInvoice() && this.rbac.can(FINANCE_MODULE_PERMISSION));

  readonly currentView = signal<PurchaseSalesView>('orders');
  readonly tab = signal<OrdersTab>('Purchase');
  readonly orderId = signal<string | null>(null);
  readonly isPurchaseView = computed(() => ['po_detail', 'gr_detail', 'po_payout'].includes(this.currentView()));

  // Filter controls. Lists read them when they (re)load, through `applied`.
  readonly search = signal('');
  readonly purchaseStatus = signal<PurchaseOrderStatus | ''>('');
  readonly salesStatus = signal<OrderListStatus | ''>('');
  readonly channel = signal<ChannelChip>('ALL');
  readonly warehouseId = signal('');
  readonly fromDate = signal('');
  readonly toDate = signal('');
  readonly deliveryDate = signal('');
  readonly rangeValid = computed(() => this.tab() === 'Sales' || isDateRangeValid(this.fromDate(), this.toDate()));
  readonly searchPlaceholder = computed(() => (this.tab() === 'Purchase' ? this.s.SEARCH_PURCHASE : this.s.SEARCH_SALES));

  /** Filters as of the last load, so "Load more" never mixes an unapplied control into the cursor. */
  private appliedPurchase = {};
  private appliedSales = {};
  private readonly started = new Set<OrdersTab>();
  private readonly typing$ = new Subject<void>();

  readonly purchases = new PagedList<PurchaseOrderRow, PurchaseOrderRow>(
    (cursor) => this.api.listPurchaseOrders(this.appliedPurchase, { limit: PURCHASE_ORDERS_PAGE_LIMIT, ...(cursor === undefined ? {} : { cursor }) }),
    (row) => row,
    (row) => row.id,
    this.destroyRef,
  );
  readonly sales = new PagedList<SalesOrderRow, SalesOrderRow>(
    (cursor) => this.api.listSalesOrders(this.appliedSales, { limit: SALES_ORDERS_PAGE_LIMIT, ...(cursor === undefined ? {} : { cursor }) }),
    (row) => row,
    (row) => row.id,
    this.destroyRef,
  );
  readonly list = computed(() => (this.tab() === 'Purchase' ? this.purchases : this.sales));

  readonly warehouses = signal<{ id: string; name: string }[]>([]);
  readonly warehousesFailed = signal(false);
  private readonly warehouseNames = computed(() => new Map(this.warehouses().map((w) => [w.id, w.name])));

  private readonly summary = signal<OrderSummaryCounts | null>(null);
  readonly kpis = computed(() => salesKpis(this.summary(), this.s.KPI_ALL_SALES));

  readonly po = new DetailLoader<PurchaseOrderDetail>((id) => this.api.getPurchaseOrder(id), this.destroyRef);
  readonly so = new DetailLoader<SalesOrderDetail>((id) => this.api.getSalesOrder(id), this.destroyRef);

  readonly receiptId = signal<string | null>(null);
  readonly receipt = computed(() => pickReceipt(this.po.data()?.receipts ?? [], this.receiptId()));
  readonly activity = computed(() => {
    const po = this.po.data();
    return po === null ? [] : purchaseActivity(po);
  });

  readonly openingInvoice = signal(false);
  readonly invoiceError = signal<string | null>(null);

  readonly purchaseHeader = computed(() => {
    switch (this.currentView()) {
      case 'gr_detail':
        return { icon: 'inventory_2', title: this.s.GR.TITLE, subtitle: this.s.GR.SUBTITLE };
      case 'po_payout':
        return { icon: 'payments', title: this.s.PAYOUT.TITLE, subtitle: this.s.PAYOUT.SUBTITLE };
      default:
        return { icon: 'description', title: this.s.PO.TITLE, subtitle: this.s.PO.SUBTITLE };
    }
  });

  private readonly commonRows = computed((): SpecRow[] => {
    const d = this.po.data();
    if (d === null) return [];
    const L = this.s.PO;
    return [
      { icon: 'description', label: L.NUMBER, value: d.poNumber },
      { icon: 'list_alt', label: L.LISTING, value: d.listingId },
      { icon: 'person', label: L.FARMER, value: d.tohfaFarmerId === DASH ? d.farmerName : `${d.farmerName} (${d.tohfaFarmerId})` },
      { icon: 'eco', label: L.PRODUCE, value: d.produce },
      { icon: 'inventory_2', label: L.ORDERED, value: d.quantityLabel },
    ];
  });

  readonly detailRows = computed((): SpecRow[] => {
    const d = this.po.data();
    if (d === null) return [];
    const L = this.s.PO;
    return [
      ...this.commonRows(),
      { icon: 'scale', label: L.RECEIVED, value: d.receivedLabel },
      { icon: 'sell', label: L.LISTED_PRICE, value: DASH },
      { icon: 'handshake', label: L.COUNTER, value: DASH },
      { icon: 'payments', label: L.TERMS, value: L.TERMS_VALUE(d.pricePerKgLabel, d.totalLabel) },
      { icon: 'warehouse', label: L.WAREHOUSE, value: this.warehouse(d.warehouseId) },
      { icon: 'calendar_today', label: L.CREATED, value: d.dateLabel },
      { icon: 'event', label: L.EXPECTED, value: d.expectedDeliveryDate ?? DASH },
      { icon: 'list_alt', label: L.RECEIPT_STATUS, value: d.receiptStatusLabel },
      { icon: 'lock', label: L.STATUS, value: d.statusLabel },
    ];
  });

  readonly receiptPoRows = computed((): SpecRow[] => {
    const d = this.po.data();
    if (d === null) return [];
    return [
      ...this.commonRows(),
      { icon: 'sell', label: this.s.GR.UNIT_PRICE, value: d.pricePerKgLabel },
      { icon: 'payments', label: this.s.GR.TOTAL, value: d.totalLabel },
      { icon: 'warehouse', label: this.s.PO.WAREHOUSE, value: this.warehouse(d.warehouseId) },
      { icon: 'lock', label: this.s.PO.STATUS, value: d.statusLabel },
      { icon: 'handshake', label: this.s.GR.NEGOTIATION, value: DASH },
    ];
  });

  readonly receiptRows = computed((): SpecRow[] => {
    const d = this.po.data();
    const r = this.receipt();
    if (d === null || r === null) return [];
    const L = this.s.GR;
    return [
      { icon: 'description', label: L.NUMBER, value: r.grnNumber },
      { icon: 'calendar_today', label: L.RECEIVED, value: r.receivedDay },
      { icon: 'link', label: L.RELATED_PO, value: d.poNumber },
      { icon: 'warehouse', label: this.s.PO.WAREHOUSE, value: this.warehouse(d.warehouseId) },
      { icon: 'scale', label: L.GROSS, value: r.grossLabel },
      { icon: 'local_shipping', label: L.VEHICLE, value: r.vehicleNumber ?? DASH },
      { icon: 'inventory_2', label: L.BATCH, value: r.batchCode ?? DASH },
      { icon: 'image', label: L.PHOTOS, value: r.photos.length === 0 ? DASH : L.PHOTO_COUNT(r.photos.length) },
      { icon: 'person', label: L.RECORDED_BY, value: DASH },
    ];
  });

  readonly payoutFarmerRows = computed((): SpecRow[] => {
    const d = this.po.data();
    if (d === null) return [];
    const L = this.s.PAYOUT;
    return [
      { icon: 'badge', label: L.FARMER_ID, value: d.tohfaFarmerId },
      { icon: 'person', label: L.FARMER_NAME, value: d.farmerName },
      { icon: 'call', label: L.CONTACT, value: DASH },
      { icon: 'account_balance', label: L.ACCOUNT, value: DASH },
    ];
  });

  readonly payoutPurchaseRows = computed((): SpecRow[] => {
    const d = this.po.data();
    if (d === null) return [];
    const L = this.s.PAYOUT;
    return [
      { icon: 'description', label: this.s.PO.NUMBER, value: d.poNumber },
      { icon: 'calendar_today', label: L.DATE, value: d.dateLabel },
      { icon: 'inventory_2', label: this.s.GR.GR_REF, value: d.receipts.length === 0 ? DASH : d.receipts.map((r) => r.grnNumber).join(', ') },
      { icon: 'eco', label: this.s.PO.PRODUCE, value: d.produce },
      { icon: 'scale', label: this.s.PO.RECEIVED, value: d.receivedLabel },
      { icon: 'sell', label: this.s.GR.UNIT_PRICE, value: d.pricePerKgLabel },
      { icon: 'payments', label: L.VALUE, value: d.totalLabel },
    ];
  });

  /** None of these are in the purchase-order response. */
  readonly payoutPaymentRows: readonly SpecRow[] = [
    { icon: 'tag', label: PS_STRINGS.PAYOUT.ID, value: DASH },
    { icon: 'verified', label: PS_STRINGS.PAYOUT.STATUS, value: DASH },
    { icon: 'tune', label: PS_STRINGS.PAYOUT.ADJUSTMENTS, value: DASH },
    { icon: 'payments', label: PS_STRINGS.PAYOUT.NET, value: DASH },
    { icon: 'account_balance', label: PS_STRINGS.PAYOUT.METHOD, value: DASH },
    { icon: 'link', label: PS_STRINGS.PAYOUT.REFERENCE, value: DASH },
  ];

  ngOnInit(): void {
    this.typing$.pipe(debounceTime(SEARCH_DEBOUNCE_MS), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reload());

    if (this.canViewPurchases() || this.canViewSales()) this.loadWarehouses();

    this.route.queryParams.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const rawId: unknown = params['id'];
      const id = typeof rawId === 'string' && rawId.trim() !== '' ? rawId.trim() : null;
      this.orderId.set(id);
      switch (params['view']) {
        case 'po_detail':
        case 'gr_detail':
        case 'po_payout':
          this.currentView.set(params['view']);
          if (id !== null && this.canViewPurchases()) this.po.open(id);
          return;
        case 'order_detail':
          this.currentView.set('order_detail');
          this.invoiceError.set(null);
          if (id !== null && this.canViewSales()) this.so.open(id);
          return;
        default:
          this.currentView.set('orders');
          this.showTab(tabFromParam(params['tab'], this.canViewSales(), this.canViewPurchases()));
      }
    });
  }

  private loadWarehouses(): void {
    this.customers
      .listActiveWarehouses()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => this.warehouses.set(rows),
        error: () => this.warehousesFailed.set(true),
      });
  }

  private loadSummary(): void {
    this.api
      .salesOrderSummary()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (counts) => this.summary.set(counts), error: () => this.summary.set(null) });
  }

  /** Shows a tab; its list loads the first time, and keeps its rows when returning from a detail. */
  private showTab(tab: OrdersTab): void {
    if (tab === 'Purchase' && !this.canViewPurchases()) return;
    const switched = this.tab() !== tab;
    this.tab.set(tab);
    if (this.started.size === 0 && this.canViewSales()) this.loadSummary();
    // The search box and warehouse are shared by both tabs, so a switch reloads with them.
    if (switched || !this.started.has(tab)) this.reload();
  }

  /** Reads the controls and loads page one of the open tab. An arrow, as the template passes it on. */
  readonly reload = (): void => {
    if (!this.rangeValid()) return;
    const tab = this.tab();
    this.started.add(tab);
    const q = searchParam(this.search());
    const warehouseId = this.warehouseId();
    const shared = { ...(q === undefined ? {} : { q }), ...(warehouseId === '' ? {} : { warehouseId }) };
    if (tab === 'Purchase') {
      const [status, from, to] = [this.purchaseStatus(), this.fromDate(), this.toDate()];
      this.appliedPurchase = {
        ...shared,
        ...(status === '' ? {} : { status }),
        ...(from === '' ? {} : { from }),
        ...(to === '' ? {} : { to }),
      };
      this.purchases.load();
      return;
    }
    const [status, channel, deliveryDate] = [this.salesStatus(), this.channel(), this.deliveryDate()];
    this.appliedSales = {
      ...shared,
      ...(status === '' ? {} : { status }),
      ...(channel === 'ALL' ? {} : { channel }),
      ...(deliveryDate === '' ? {} : { deliveryDate }),
    };
    this.sales.load();
  };

  readonly retryPurchase = (): void => this.po.retry();
  readonly retrySales = (): void => this.so.retry();

  /** An attempt may have changed the order: re-read it, and let the list reload when it is next shown. */
  onOrderAttempted(): void {
    this.so.refresh();
    this.started.delete('Sales');
    this.loadSummary();
  }

  onSearch(value: string): void {
    this.search.set(value);
    this.typing$.next();
  }

  selectTab(tab: OrdersTab): void {
    this.backToList(tab);
  }

  selectChannel(channel: ChannelChip): void {
    this.channel.set(channel);
    this.reload();
  }

  openSalesKpi(status: OrderListStatus | null): void {
    this.salesStatus.set(status ?? '');
    if (this.tab() === 'Sales') this.reload();
    else this.selectTab('Sales');
  }

  resetFilters(): void {
    this.search.set('');
    this.purchaseStatus.set('');
    this.salesStatus.set('');
    this.channel.set('ALL');
    this.warehouseId.set('');
    this.fromDate.set('');
    this.toDate.set('');
    this.deliveryDate.set('');
    this.reload();
  }

  goToDashboard(): void {
    void this.router.navigate(['/dashboard']);
  }

  backToList(tab: OrdersTab): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { view: 'orders', tab } });
  }

  navigateTo(view: Exclude<PurchaseSalesView, 'orders'>, id: string): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { view, id } });
  }

  openGenerateInvoice(): void {
    void this.router.navigate(['/payouts'], { queryParams: { tab: 'invoices' } });
  }

  /**
   * The signed link is short-lived, so it is fetched on each click. The tab is opened inside the
   * click (a later window.open is blocked as a pop-up) and pointed at the link when it arrives.
   */
  openInvoice(invoiceId: string): void {
    if (this.openingInvoice()) return;
    this.invoiceError.set(null);
    const target = window.open('', '_blank');
    if (target === null) {
      this.invoiceError.set(this.s.SO.POPUP_BLOCKED);
      return;
    }
    target.opener = null;
    this.openingInvoice.set(true);
    this.api.invoiceDownloadUrl(invoiceId).subscribe({
      next: (url) => {
        this.openingInvoice.set(false);
        target.location.href = url;
      },
      error: (err: unknown) => {
        this.openingInvoice.set(false);
        target.close();
        this.invoiceError.set(errorMessage(err));
      },
    });
  }

  warehouse(id: string | null): string {
    return warehouseName(id, this.warehouseNames());
  }

  chipLabel(chip: ChannelChip): string {
    return chip === 'ALL' ? this.s.ALL_CHANNELS : channelLabel(chip);
  }

  purchaseStatusLabel(status: PurchaseOrderStatus): string {
    return purchaseStatusView(status).label;
  }

  salesStatusLabel(status: OrderListStatus): string {
    return salesStatusView(status).label;
  }

  kpiIcon(status: OrderListStatus | null): string {
    if (status === null) return 'shopping_cart';
    if (status === 'DELIVERED') return 'local_shipping';
    return status === 'CONFIRMED' ? 'inventory_2' : 'check_circle';
  }

  activityText(entry: ActivityEntry): string {
    if (entry.kind === 'issued') return this.s.PO.ISSUED(entry.ref);
    return entry.kind === 'receipt' ? this.s.PO.RECEIPT(entry.ref) : this.s.PO.SHORT_CLOSED(entry.ref);
  }

  otpText(order: SalesOrderDetail): string {
    // The API sends otpRequired false once the code is verified, so verified is read first.
    if (order.otpVerified) return this.s.SO.OTP_VERIFIED;
    return order.otpRequired ? this.s.SO.OTP_PENDING : this.s.SO.OTP_NOT_REQUIRED;
  }

  byId(_: number, row: { id: string }): string {
    return row.id;
  }
}
