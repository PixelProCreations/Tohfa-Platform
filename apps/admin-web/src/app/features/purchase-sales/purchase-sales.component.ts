import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  type OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TohfaActionCardComponent } from '../../shared/tohfa-action-card.component';
import { TohfaKpiCardComponent } from '../../shared/tohfa-kpi-card.component';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';

export type PurchaseSalesView =
  | 'dashboard'
  | 'new_sale'
  | 'select_products'
  | 'payment'
  | 'horeca_b2b'
  | 'orders'
  | 'market_day_sales'
  | 'invoices'
  | 'invoice_detail'
  | 'sale_detail'
  | 'po_detail'
  | 'gr_detail'
  | 'order_detail';

export interface DetailedOrder {
  id: string;
  type: 'Purchase' | 'Sales';
  party: string;
  product: string;
  grade: string;
  quantity: string;
  unitPrice: number;
  total: number;
  orderDate: string;
  fulfilment: 'Warehouse Purchase' | 'Direct Pickup' | 'Home Delivery' | 'Delivery' | 'Pickup';
  status:
  | 'PO Created'
  | 'Received'
  | 'Completed'
  | 'New'
  | 'Pending Packing'
  | 'Ready'
  | 'Out for Delivery'
  | 'Delivered'
  | 'Pending'
  | 'Cancelled';
}

export interface CatalogProduct {
  id: string;
  name: string;
  category: string;
  grade: 'Grade 1' | 'Grade 2' | 'Grade 3';
  price: number;
  availableQty: number;
  stockStatus: 'Available' | 'Low Stock' | 'Out of Stock';
  selectedQty: number;
  isAdded: boolean;
}

export interface HorecaItem {
  id: string;
  sNo: number;
  product: string;
  grade: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}

export interface MarketProduct {
  name: string;
  grade: string;
  openingStock: number;
  qtySold: number;
  remainingStock: number;
  pricePerKg: number;
  status: 'In Stock' | 'Low Stock' | 'Out of Stock';
}

export interface MarketTransaction {
  saleId: string;
  product: string;
  grade: string;
  quantity: number;
  amount: number;
  paymentStatus: 'Paid' | 'Pending';
  paymentMode: 'UPI' | 'Cash';
  date: string;
}

export interface AttentionItem {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  count: number;
  type: 'payment_pending' | 'stock_issue' | 'failed_sale' | 'invoice_issue';
  details: string[];
}

@Component({
  selector: 'tohfa-purchase-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, TohfaKpiCardComponent, TohfaActionCardComponent, TohfaSectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="purchase-sales-container">
      <!-- TOAST NOTIFICATION -->
      <div *ngIf="toastMessage()" class="toast-popup" (click)="toastMessage.set(null)">
        <span class="toast-icon">✓</span>
        <span>{{ toastMessage() }}</span>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 1: DASHBOARD (MAIN PURCHASE & SALES DASHBOARD) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'dashboard'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
            </div>
            <div class="title-group">
              <h1 class="page-title">Purchase &amp; Sales Management Dashboard</h1>
              <p class="page-subtitle">Monitor daily channel sales, recent orders, and operational alerts across {{ selectedWarehouse() }}.</p>
            </div>
          </div>

          <div class="header-right">
            <div class="warehouse-select-box">
              <span class="material-symbols-outlined wh-home-icon" aria-hidden="true">warehouse</span>
              <select
                class="warehouse-select"
                [ngModel]="selectedWarehouse()"
                (ngModelChange)="selectedWarehouse.set($event)"
              >
                <option value="Coonoor Warehouse">Coonoor Warehouse</option>
                <option value="Ooty Central Warehouse">Ooty Central Warehouse</option>
                <option value="Kotagiri Sub-Warehouse">Kotagiri Sub-Warehouse</option>
              </select>
              <span class="material-symbols-outlined wh-chevron" aria-hidden="true">expand_more</span>
            </div>
          </div>
        </header>

        <!-- SECTION 1: TODAY'S SALES BY CHANNEL (6 KPI CARDS COMPONENT) -->
        <section class="kpi-section">
          <h2 class="section-title">Today's Sales by Channel</h2>
          <div class="kpi-cards-grid">
            <tohfa-kpi-card
              label="Today's Sales · 42 txns"
              value="₹24,850"
              icon="receipt_long"
              tone="amber"
              layout="vertical"
              [clickable]="true"
              (cardClick)="openAllOrdersFromDashboard()"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Direct · 18 sales"
              value="₹8,450"
              icon="storefront"
              tone="amber"
              layout="vertical"
              [clickable]="true"
              (cardClick)="openSalesOrdersFromDashboard()"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Market · 15 sales"
              value="₹7,200"
              icon="local_mall"
              tone="amber"
              layout="vertical"
              [clickable]="true"
              (cardClick)="navigateTo('market_day_sales')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="HORECA · 5 orders"
              value="₹4,800"
              icon="restaurant"
              tone="amber"
              layout="vertical"
              [clickable]="true"
              (cardClick)="navigateTo('horeca_b2b')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="B2B · 4 orders"
              value="₹4,400"
              icon="apartment"
              tone="amber"
              layout="vertical"
              [clickable]="true"
              (cardClick)="navigateTo('horeca_b2b')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Needs Attention"
              value="5"
              icon="warning"
              tone="warn"
              layout="vertical"
              [clickable]="true"
              [highlightValue]="true"
              (cardClick)="openDefaultAttentionModal()"
            ></tohfa-kpi-card>
          </div>
        </section>

        <!-- SECTION 2: QUICK ACTIONS (6 ACTION CARDS COMPONENT) -->
        <section class="quick-actions-section">
          <h2 class="section-title">Quick Actions</h2>
          <div class="quick-actions-grid">
            <tohfa-action-card
              label="New Sale"
              icon="add_shopping_cart"
              layout="stacked"
              (actionClick)="navigateTo('new_sale')"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Market Day Sales"
              icon="storefront"
              layout="stacked"
              (actionClick)="navigateTo('market_day_sales')"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Purchase & Sales"
              icon="list_alt"
              layout="stacked"
              (actionClick)="openAllOrdersFromDashboard()"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Create HORECA & B2B Order"
              icon="restaurant"
              layout="stacked"
              (actionClick)="navigateTo('horeca_b2b')"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Generate Invoice"
              icon="note_add"
              layout="stacked"
              (actionClick)="openGenerateInvoiceModal()"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Billing & Invoices"
              icon="receipt_long"
              layout="stacked"
              (actionClick)="openBillingInvoicesModal()"
            ></tohfa-action-card>
          </div>
        </section>

        <!-- SECTION 3: 3-COLUMN CONTENT SECTION USING SECTION CARD COMPONENT -->
        <section class="dashboard-three-col-grid">
          <tohfa-section-card title="Today's Sales Summary" icon="bar_chart" headerTone="peach" [noPadding]="true">
            <div class="dash-summary-body">
              <div class="summary-channel-item" (click)="openSalesOrdersFromDashboard()">
                <div class="sch-top">
                  <div class="sch-label-wrap">
                    <span class="sch-dot dot-amber"></span>
                    <span class="sch-name">Direct</span>
                    <span class="sch-meta">18 txns</span>
                  </div>
                  <span class="sch-amt">₹8,450</span>
                </div>
                <div class="sch-bar-track"><div class="sch-bar-fill fill-amber" style="width: 34%;"></div></div>
              </div>

              <div class="summary-channel-item" (click)="navigateTo('market_day_sales')">
                <div class="sch-top">
                  <div class="sch-label-wrap">
                    <span class="sch-dot dot-brown"></span>
                    <span class="sch-name">Market</span>
                    <span class="sch-meta">15 txns</span>
                  </div>
                  <span class="sch-amt">₹7,200</span>
                </div>
                <div class="sch-bar-track"><div class="sch-bar-fill fill-brown" style="width: 29%;"></div></div>
              </div>

              <div class="summary-channel-item" (click)="navigateTo('horeca_b2b')">
                <div class="sch-top">
                  <div class="sch-label-wrap">
                    <span class="sch-dot dot-info"></span>
                    <span class="sch-name">HORECA</span>
                    <span class="sch-meta">5 orders</span>
                  </div>
                  <span class="sch-amt">₹4,800</span>
                </div>
                <div class="sch-bar-track"><div class="sch-bar-fill fill-info" style="width: 19%;"></div></div>
              </div>

              <div class="summary-channel-item" (click)="navigateTo('horeca_b2b')">
                <div class="sch-top">
                  <div class="sch-label-wrap">
                    <span class="sch-dot dot-purple"></span>
                    <span class="sch-name">B2B</span>
                    <span class="sch-meta">4 orders</span>
                  </div>
                  <span class="sch-amt">₹4,400</span>
                </div>
                <div class="sch-bar-track"><div class="sch-bar-fill fill-purple" style="width: 18%;"></div></div>
              </div>
            </div>
            <div class="dash-summary-footer">
              <div class="dsf-left">
                <span class="dsf-lbl">Total Sales</span>
                <span class="dsf-sub">42 transactions today</span>
              </div>
              <span class="dsf-val">₹24,850</span>
            </div>
          </tohfa-section-card>

          <tohfa-section-card
            title="Recent Orders"
            icon="receipt_long"
            headerTone="peach"
            actionLabel="View all"
            [noPadding]="true"
            (actionClick)="openAllOrdersFromDashboard()"
          >
            <div class="table-responsive">
              <table class="tohfa-table dash-orders-table">
                <thead>
                  <tr>
                    <th>ORDER ID</th>
                    <th>TYPE</th>
                    <th>PARTY</th>
                    <th>PRODUCT &amp; GRADE</th>
                    <th>QTY</th>
                    <th>TOTAL</th>
                    <th>STATUS</th>
                    <th>ORDER DATE</th>
                    <th class="text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let order of recentOrders().slice(0, 6)" class="clickable-row" (click)="openOrderDetail(order)">
                    <td class="cell-id">{{ order.id }}</td>
                    <td>
                      <span class="type-pill" [class.type-purchase]="order.type === 'Purchase'" [class.type-sales]="order.type === 'Sales'">
                        {{ order.type }}
                      </span>
                    </td>
                    <td class="cell-party">{{ order.party }}</td>
                    <td class="cell-product">{{ order.product }} · {{ order.grade }}</td>
                    <td class="cell-qty">{{ order.quantity }}</td>
                    <td class="cell-total">₹{{ order.total | number }}</td>
                    <td>
                      <span class="status-badge" [ngClass]="getDetailedStatusClass(order.status)">
                        {{ order.status }}
                      </span>
                    </td>
                    <td class="cell-date">{{ order.orderDate }}</td>
                    <td class="text-right" (click)="$event.stopPropagation()">
                      <button class="icon-action-btn" type="button" title="View Order Details" (click)="openOrderDetail(order)">
                        <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </tohfa-section-card>

          <tohfa-section-card title="Needs Attention" icon="error_outline" headerTone="peach">
            <div class="attention-items-list">
              <div
                *ngFor="let item of attentionList()"
                class="attention-item-row"
                (click)="openAttentionModal(item)"
              >
                <div class="attention-item-left">
                  <div class="attention-item-icon" [ngClass]="'att-' + item.type">
                    <span class="material-symbols-outlined" aria-hidden="true">{{ getAttentionIcon(item.type) }}</span>
                  </div>
                  <div class="attention-item-text">
                    <div class="item-title">{{ item.title }}</div>
                    <div class="item-subtitle">{{ item.subtitle }}</div>
                  </div>
                </div>
                <span class="material-symbols-outlined attention-chevron" aria-hidden="true">chevron_right</span>
              </div>
            </div>
          </tohfa-section-card>
        </section>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 2: NEW SALE (IMAGE 5) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'new_sale'" class="view-content fade-in">
        <header class="page-top-header new-sale-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
            </div>
            <div class="title-group">
              <h1 class="page-title">New Sale</h1>
              <p class="page-subtitle">Create a new sales order for customers.</p>
            </div>
          </div>

          <div class="header-right">
            <button class="back-link-btn" type="button" (click)="goBackFromSubView()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dashboard</span>
            </button>
          </div>
        </header>

        <div class="new-sale-grid">
          <div class="new-sale-left-col">
            <div class="form-card">
              <h3 class="form-card-title">Warehouse</h3>
              <div class="warehouse-tint-box">
                <span class="material-symbols-outlined wh-home-icon" aria-hidden="true">warehouse</span>
                <select
                  class="warehouse-tint-select"
                  [ngModel]="newSaleWarehouse()"
                  (ngModelChange)="newSaleWarehouse.set($event)"
                >
                  <option value="Coonoor Warehouse">Coonoor Warehouse</option>
                  <option value="Ooty Central Warehouse">Ooty Central Warehouse</option>
                  <option value="Kotagiri Sub-Warehouse">Kotagiri Sub-Warehouse</option>
                </select>
                <span class="material-symbols-outlined box-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="form-card">
              <h3 class="form-card-title">Sales Channel</h3>
              <div class="channel-options-list">
                <div
                  class="channel-option-row"
                  [class.selected]="newSaleChannel() === 'Direct Customer'"
                  (click)="newSaleChannel.set('Direct Customer')"
                >
                  <div class="radio-indicator" [class.checked]="newSaleChannel() === 'Direct Customer'">
                    <div class="radio-dot" *ngIf="newSaleChannel() === 'Direct Customer'"></div>
                  </div>
                  <span class="material-symbols-outlined channel-mat-icon" aria-hidden="true">person</span>
                  <span class="channel-name">Direct Customer</span>
                </div>

                <div
                  class="channel-option-row"
                  [class.selected]="newSaleChannel() === 'Live Market'"
                  (click)="newSaleChannel.set('Live Market')"
                >
                  <div class="radio-indicator" [class.checked]="newSaleChannel() === 'Live Market'">
                    <div class="radio-dot" *ngIf="newSaleChannel() === 'Live Market'"></div>
                  </div>
                  <span class="material-symbols-outlined channel-mat-icon" aria-hidden="true">storefront</span>
                  <span class="channel-name">Live Market</span>
                </div>

                <div
                  class="channel-option-row"
                  [class.selected]="newSaleChannel() === 'HORECA Orders'"
                  (click)="openHorecaFromSale('Hotel')"
                >
                  <div class="radio-indicator" [class.checked]="newSaleChannel() === 'HORECA Orders'">
                    <div class="radio-dot" *ngIf="newSaleChannel() === 'HORECA Orders'"></div>
                  </div>
                  <span class="material-symbols-outlined channel-mat-icon" aria-hidden="true">restaurant</span>
                  <span class="channel-name">HORECA Orders</span>
                </div>

                <div
                  class="channel-option-row"
                  [class.selected]="newSaleChannel() === 'B2B'"
                  (click)="openHorecaFromSale('B2B')"
                >
                  <div class="radio-indicator" [class.checked]="newSaleChannel() === 'B2B'">
                    <div class="radio-dot" *ngIf="newSaleChannel() === 'B2B'"></div>
                  </div>
                  <span class="material-symbols-outlined channel-mat-icon" aria-hidden="true">apartment</span>
                  <span class="channel-name">B2B</span>
                </div>
              </div>
            </div>

            <div class="form-card">
              <h3 class="form-card-title">Customer</h3>
              <div class="customer-select-box">
                <span class="material-symbols-outlined cust-mat-icon" aria-hidden="true">group</span>
                <select
                  class="customer-select"
                  [ngModel]="selectedCustomerName()"
                  (ngModelChange)="selectedCustomerName.set($event)"
                >
                  <option value="Select Customer / Walk-in">Select Customer / Walk-in</option>
                  <option value="Rajesh Kumar">Rajesh Kumar (CUS-00291)</option>
                  <option value="Hotel Saravana">Hotel Saravana (CUS-00104)</option>
                  <option value="Nilgiri Fresh Mart">Nilgiri Fresh Mart (CUS-00085)</option>
                  <option value="Priya">Priya (CUS-00312)</option>
                  <option value="Arun">Arun (CUS-00188)</option>
                </select>
                <span class="material-symbols-outlined box-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>
          </div>

          <div class="new-sale-right-col">
            <div class="products-card">
              <div class="products-card-header">
                <h3 class="form-card-title products-title">Products</h3>
                <button class="btn-select-products" type="button" (click)="navigateTo('select_products')">
                  <span class="plus-icon">+</span>
                  <span>Select Products</span>
                </button>
              </div>

              <!-- EMPTY STATE (matching Image 5) -->
              <div *ngIf="selectedProductsCount() === 0" class="products-empty-state">
                <div class="empty-cart-icon">
                  <span class="material-symbols-outlined empty-cart-mat" aria-hidden="true">shopping_cart</span>
                </div>
                <h4 class="empty-title">No products added</h4>
                <p class="empty-subtitle">Please select products to create this sale.</p>
              </div>

              <!-- POPULATED STATE WITH ADDED ITEMS -->
              <div *ngIf="selectedProductsCount() > 0" class="products-table-wrapper">
                <table class="tohfa-table">
                  <thead>
                    <tr>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>UNIT PRICE</th>
                      <th>QUANTITY</th>
                      <th>TOTAL</th>
                      <th class="text-right">ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let p of addedProductsList()">
                      <td class="cell-bold-ink">{{ p.name }}</td>
                      <td>{{ p.grade }}</td>
                      <td>₹{{ p.price }}.00/kg</td>
                      <td>{{ p.selectedQty }} KG</td>
                      <td class="cell-total font-bold">₹{{ p.price * p.selectedQty | number }}</td>
                      <td class="text-right">
                        <button class="icon-trash-btn" type="button" (click)="removeProductFromSale(p)">✕</button>
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div class="sale-summary-bar">
                  <div class="summary-breakdown">
                    <div class="sum-item">
                      <span>Items:</span>
                      <strong>{{ selectedProductsCount() }}</strong>
                    </div>
                    <div class="sum-item grand-total">
                      <span>Total Amount:</span>
                      <strong class="grand-val">₹{{ selectedProductsTotal() | number }}</strong>
                    </div>
                  </div>

                  <div class="sale-actions">
                    <button class="btn-cancel" type="button" (click)="clearSelectedProducts()">Clear</button>
                    <button class="btn-confirm-orange" type="button" (click)="navigateTo('payment')">
                      Proceed to Payment →
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 3: SELECT PRODUCTS SCREEN (IMAGE 2: SA-M8-S03a FULL SCREEN) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'select_products'" class="view-content fade-in">
        <!-- HEADER -->
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="8" cy="21" r="1"></circle>
                <circle cx="19" cy="21" r="1"></circle>
                <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
              </svg>
            </div>
            <div class="title-group">
              <h1 class="page-title">Select Products</h1>
              <p class="page-subtitle">Choose products, check availability and add to this sale.</p>
            </div>
          </div>

          <div class="header-right">
            <button class="back-link-btn" type="button" (click)="navigateTo('new_sale')">
              ← Back to New Sale
            </button>
          </div>
        </header>

        <!-- FILTER TOOLBAR (MATCHING IMAGE 2) -->
        <div class="select-prod-toolbar">
          <div class="search-input-box">
            <span class="search-icon">🔍</span>
            <input
              type="text"
              class="toolbar-search-input"
              placeholder="Search product, crop, grade, batch..."
              [ngModel]="catalogSearchQuery()"
              (ngModelChange)="catalogSearchQuery.set($event)"
            />
          </div>

          <div class="dropdown-filter-wrap">
            <select
              class="toolbar-select"
              [ngModel]="catalogCropTypeFilter()"
              (ngModelChange)="catalogCropTypeFilter.set($event)"
            >
              <option value="All Crops">Crop Type: All Crops</option>
              <option value="Vegetables">Crop Type: Vegetables</option>
              <option value="Fruits">Crop Type: Fruits</option>
            </select>
          </div>

          <div class="dropdown-filter-wrap">
            <select
              class="toolbar-select"
              [ngModel]="catalogGradeFilter()"
              (ngModelChange)="catalogGradeFilter.set($event)"
            >
              <option value="All Grades">Grade: All Grades</option>
              <option value="Grade 1">Grade: Grade 1</option>
              <option value="Grade 2">Grade: Grade 2</option>
              <option value="Grade 3">Grade: Grade 3</option>
            </select>
          </div>

          <div class="dropdown-filter-wrap">
            <select
              class="toolbar-select"
              [ngModel]="catalogAvailabilityFilter()"
              (ngModelChange)="catalogAvailabilityFilter.set($event)"
            >
              <option value="All">Availability: All</option>
              <option value="Available">Availability: Available</option>
              <option value="Low Stock">Availability: Low Stock</option>
            </select>
          </div>

          <button class="btn-reset-light" type="button" (click)="resetCatalogFilters()">
            <span>↺</span>
            <span>Reset</span>
          </button>
        </div>

        <!-- FILTER TABS (MATCHING IMAGE 2) -->
        <div class="catalog-tab-pills">
          <button
            class="cat-tab-pill"
            [class.active]="catalogActiveTab() === 'All'"
            (click)="catalogActiveTab.set('All')"
          >
            All Products (10)
          </button>
          <button
            class="cat-tab-pill"
            [class.active]="catalogActiveTab() === 'Grade 1'"
            (click)="catalogActiveTab.set('Grade 1')"
          >
            Grade 1 (5)
          </button>
          <button
            class="cat-tab-pill"
            [class.active]="catalogActiveTab() === 'Grade 2'"
            (click)="catalogActiveTab.set('Grade 2')"
          >
            Grade 2 (3)
          </button>
          <button
            class="cat-tab-pill"
            [class.active]="catalogActiveTab() === 'Grade 3'"
            (click)="catalogActiveTab.set('Grade 3')"
          >
            Grade 3 (0)
          </button>
          <button
            class="cat-tab-pill"
            [class.active]="catalogActiveTab() === 'Low Stock'"
            (click)="catalogActiveTab.set('Low Stock')"
          >
            Low Stock (2)
          </button>
        </div>

        <!-- PRODUCTS TABLE (MATCHING IMAGE 2) -->
        <div class="catalog-table-card">
          <div class="table-responsive">
            <table class="tohfa-table catalog-table">
              <thead>
                <tr>
                  <th>PRODUCT</th>
                  <th>GRADE</th>
                  <th>PRICE (₹/KG)</th>
                  <th>AVAILABLE QTY</th>
                  <th>STOCK STATUS</th>
                  <th>QUANTITY</th>
                  <th class="text-right">ACTION</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let p of filteredCatalogProducts()">
                  <td>
                    <div class="prod-identity-cell">
                      <div class="prod-img-box">🥕</div>
                      <div>
                        <div class="cell-bold-ink">{{ p.name }}</div>
                        <div class="cell-sub-slate">{{ p.category }}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span
                      class="grade-pill"
                      [class.g1]="p.grade === 'Grade 1'"
                      [class.g2]="p.grade === 'Grade 2'"
                      [class.g3]="p.grade === 'Grade 3'"
                    >
                      {{ p.grade }}
                    </span>
                  </td>
                  <td class="cell-bold-ink">₹{{ p.price | number:'1.2-2' }}</td>
                  <td>{{ p.availableQty }} KG</td>
                  <td>
                    <span
                      class="stock-status-lbl"
                      [class.status-available]="p.stockStatus === 'Available'"
                      [class.status-low]="p.stockStatus === 'Low Stock'"
                    >
                      {{ p.stockStatus }}
                    </span>
                  </td>
                  <td>
                    <div *ngIf="p.isAdded" class="stepper-inline">
                      <button class="step-btn" (click)="updateCatalogQty(p, -1)">−</button>
                      <span class="step-num">{{ p.selectedQty }} KG</span>
                      <button class="step-btn" (click)="updateCatalogQty(p, 1)">+</button>
                    </div>
                    <span *ngIf="!p.isAdded" class="empty-dash">—</span>
                  </td>
                  <td class="text-right">
                    <button
                      *ngIf="!p.isAdded"
                      class="btn-catalog-add"
                      type="button"
                      (click)="addCatalogProduct(p)"
                    >
                      Add
                    </button>
                    <span *ngIf="p.isAdded" class="pill-added-mint">
                      ✓ Added
                    </span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- STICKY BOTTOM BAR (MATCHING IMAGE 2) -->
        <div class="catalog-bottom-bar">
          <div class="bar-left-summary">
            <span class="bar-cart-icon">🛒</span>
            <div class="selected-text-block">
              <span class="selected-count-title">{{ selectedProductsCount() }} Products Selected</span>
              <span class="selected-crops-sub">{{ selectedProductsSummaryString() }}</span>
            </div>
          </div>

          <div class="bar-right-action">
            <button
              class="btn-continue-orange"
              type="button"
              [disabled]="selectedProductsCount() === 0"
              (click)="navigateTo('payment')"
            >
              Continue →
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 4: PAYMENT SCREEN (EXACT UI MATCH - SA-M8-S04b) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'payment'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header">
          <div class="header-left">
            <button
              class="btn-back-circle"
              type="button"
              (click)="goBackFromPayment()"
              title="Back"
              aria-label="Back to previous screen"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge" style="width: 38px; height: 38px;">
              <span class="material-symbols-outlined" aria-hidden="true">payments</span>
            </div>
            <h1 class="page-title">Payment</h1>
          </div>
        </header>

        <!-- 2-COLUMN PAYMENT GRID -->
        <div class="payment-two-col-grid">
          <!-- LEFT COLUMN: UNIFIED ORDER DETAILS CARD -->
          <div class="payment-left-col">
            <div class="form-card payment-order-details-card">
              <div class="card-header-with-badge">
                <h3 class="pay-section-heading">Order Details</h3>
                <span class="order-id-peach-badge">Order ID: SALE-00251</span>
              </div>

              <!-- Customer Box -->
              <div class="customer-info-row">
                <div class="cust-avatar-pill">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                </div>
                <div class="cust-details-block">
                  <span class="cust-lbl">Customer</span>
                  <span class="cust-name-val">{{ selectedCustomerName() !== 'Select Customer / Walk-in' ? selectedCustomerName() : 'Rajesh Kumar' }}</span>
                </div>
                <div class="cust-id-block">
                  <span class="cust-lbl">Customer ID</span>
                  <span class="cust-id-val">CUS-00291</span>
                </div>
              </div>

              <!-- Order Items Section -->
              <h3 class="pay-section-heading" style="margin: 20px 0 10px 0;">Order Items</h3>

              <div class="payment-items-table-box">
                <table class="tohfa-table payment-items-table">
                  <thead>
                    <tr>
                      <th style="width: 62px;">S.NO</th>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>QTY (KG)</th>
                      <th class="text-right">AMOUNT (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let item of paymentLineItems(); let idx = index">
                      <td class="cell-bold-ink">{{ idx + 1 }}</td>
                      <td>
                        <div class="pay-prod-cell">
                          <span class="prod-thumb-dashed">
                            <span class="material-symbols-outlined" aria-hidden="true">eco</span>
                          </span>
                          <span class="cell-bold-ink">{{ item.product }}</span>
                        </div>
                      </td>
                      <td>
                        <span class="grade-pill" [class.g1]="item.grade === 'Grade 1'" [class.g2]="item.grade === 'Grade 2'" [class.g3]="item.grade === 'Grade 3'">{{ item.grade }}</span>
                      </td>
                      <td class="cell-bold-ink">{{ item.qty }} KG</td>
                      <td class="text-right cell-bold-ink">₹{{ item.amount }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <!-- Totals Box -->
              <div class="payment-totals-card-box">
                <div class="p-total-row">
                  <span class="p-tot-lbl">Subtotal</span>
                  <span class="p-tot-val">₹{{ paymentDueAmount() }}</span>
                </div>
                <div class="p-total-row">
                  <span class="p-tot-lbl">Discount</span>
                  <span class="p-tot-val">₹0</span>
                </div>
                <div class="p-total-row">
                  <span class="p-tot-lbl">GST (0%)</span>
                  <span class="p-tot-val">₹0</span>
                </div>
                <div class="total-due-highlight">
                  <span class="p-due-lbl">Total Due</span>
                  <span class="p-due-val">₹{{ paymentDueAmount() }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- RIGHT COLUMN: PAYMENT CARD -->
          <div class="payment-right-col">
            <div class="form-card payment-action-card">
              <h3 class="pay-section-heading" style="margin-bottom: 14px;">Payment</h3>

              <!-- Hero Amount Box -->
              <div class="hero-amount-box">
                <div class="hero-amount-num">₹{{ paymentDueAmount() }}</div>
                <div class="hero-amount-sub">AMOUNT DUE</div>
              </div>

              <!-- Payment Method Selector -->
              <div class="field-block">
                <label class="pay-field-lbl">Payment Method</label>
                <div class="payment-methods-grid">
                  <button
                    type="button"
                    class="pay-method-btn"
                    [class.active]="selectedPayMethod() === 'Cash'"
                    (click)="selectedPayMethod.set('Cash')"
                  >
                    <span class="material-symbols-outlined pay-method-mat" aria-hidden="true">payments</span>
                    <span class="pay-method-name">Cash</span>
                  </button>

                  <button
                    type="button"
                    class="pay-method-btn"
                    [class.active]="selectedPayMethod() === 'UPI'"
                    (click)="selectedPayMethod.set('UPI'); showUpiModal.set(true)"
                  >
                    <span class="material-symbols-outlined pay-method-mat" aria-hidden="true">qr_code_2</span>
                    <span class="pay-method-name">UPI</span>
                  </button>

                  <button
                    type="button"
                    class="pay-method-btn"
                    [class.active]="selectedPayMethod() === 'Card'"
                    (click)="selectedPayMethod.set('Card'); showCardModal.set(true)"
                  >
                    <span class="material-symbols-outlined pay-method-mat" aria-hidden="true">credit_card</span>
                    <span class="pay-method-name">Card</span>
                  </button>

                  <button
                    type="button"
                    class="pay-method-btn"
                    [class.active]="selectedPayMethod() === 'Wallet'"
                    (click)="selectedPayMethod.set('Wallet')"
                  >
                    <span class="material-symbols-outlined pay-method-mat" aria-hidden="true">account_balance_wallet</span>
                    <span class="pay-method-name">Wallet</span>
                  </button>
                </div>
              </div>

              <!-- CASH AMOUNT RECEIVED & CHANGE -->
              <div *ngIf="selectedPayMethod() === 'Cash'" class="cash-inputs-block">
                <div class="field-block" style="margin-bottom: 12px;">
                  <label class="pay-field-lbl">Amount Received <span class="req-star">*</span></label>
                  <div class="amount-received-input-wrap">
                    <input
                      type="number"
                      class="amount-input-box"
                      [(ngModel)]="amountReceived"
                    />
                    <span class="currency-rupee-hint">₹</span>
                  </div>
                </div>

                <div class="change-display-card">
                  <span class="change-lbl">Change</span>
                  <span class="change-num">₹{{ calculatedChange() }}</span>
                </div>
              </div>

              <!-- Payment Summary (Heading above box matching Image 2) -->
              <div class="pay-summary-section">
                <h4 class="pay-summary-heading">Payment Summary</h4>
                <div class="payment-summary-box">
                  <div class="pay-summary-grid">
                    <div>
                      <span class="ps-k">Amount</span>
                      <span class="ps-v">₹{{ paymentDueAmount() }}</span>
                    </div>
                    <div>
                      <span class="ps-k">Method</span>
                      <span class="ps-v">{{ selectedPayMethod() }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Confirm Payment Button -->
              <button
                class="btn-confirm-payment-full"
                type="button"
                (click)="onConfirmPaymentClick()"
              >
                <span class="material-symbols-outlined" aria-hidden="true">payments</span>
                <span>Confirm Payment</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL: UPI PAYMENT MODAL (IMAGE 4: SA-M8-S04b1) -->
      <!-- =================================================================== -->
      <div *ngIf="showUpiModal()" class="modal-backdrop fade-in" (click)="showUpiModal.set(false)">
        <div class="modal-card upi-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">qr_code_2</span>
              </div>
              <div>
                <h3 class="modal-title">UPI Payment</h3>
                <p class="modal-subtitle">Scan the QR code using any UPI app to complete payment.</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showUpiModal.set(false)" aria-label="Close modal">✕</button>
          </div>

          <div class="modal-body">
            <div class="upi-body-grid">
              <!-- Left: QR Code -->
              <div class="qr-code-column">
                <div class="qr-code-graphic">
                  <div class="qr-pattern-box">
                    <span class="qr-finder-tr"></span>
                    <span class="qr-finder-bl"></span>
                    <div class="qr-center-brand">TOHFA</div>
                  </div>
                </div>

                <div class="upi-status-badges">
                  <span class="pill-awaiting-payment"><span class="await-dot">●</span> Awaiting Payment</span>
                  <span class="pill-timer">
                    <span class="material-symbols-outlined" aria-hidden="true">schedule</span>
                    Expires in 04:58
                  </span>
                </div>

                <div class="upi-apps-label">Pay using any UPI app</div>
                <div class="upi-apps-row">
                  <span class="upi-app-pill">Google Pay</span>
                  <span class="upi-app-pill">PhonePe</span>
                  <span class="upi-app-pill">Paytm</span>
                  <span class="upi-app-pill">BHIM</span>
                </div>
              </div>

              <!-- Right: Amount to Pay & Order Metadata -->
              <div class="upi-details-column">
                <div class="upi-amount-box">
                  <span class="amt-lbl">Amount to Pay</span>
                  <span class="amt-num">₹{{ paymentDueAmount() }}</span>
                </div>

                <div class="upi-meta-rows">
                  <div class="u-meta-item">
                    <span class="u-k">Order ID</span>
                    <span class="u-v font-bold">SALE-00251</span>
                  </div>
                  <div class="u-meta-item">
                    <span class="u-k">Customer</span>
                    <span class="u-v font-bold">{{ selectedCustomerName() !== 'Select Customer / Walk-in' ? selectedCustomerName() : 'Rajesh Kumar' }}</span>
                  </div>
                  <div class="u-meta-item">
                    <span class="u-k">Customer ID</span>
                    <span class="u-v font-bold">CUS-00291</span>
                  </div>
                  <div class="u-meta-item">
                    <span class="u-k">UPI ID</span>
                    <span class="u-v font-bold">tohfa.pay&#64;upi</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer modal-footer-split">
            <button class="btn-confirm-orange modal-cta-expand" type="button" (click)="completeUpiPayment()">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">check_circle</span>
              <span>I've Completed Payment</span>
            </button>
            <button class="btn-cancel" type="button" (click)="showUpiModal.set(false)">
              Cancel
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL: CARD PAYMENT MODAL (IMAGE 5) -->
      <!-- =================================================================== -->
      <div *ngIf="showCardModal()" class="modal-backdrop fade-in" (click)="showCardModal.set(false)">
        <div class="modal-card card-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">credit_card</span>
              </div>
              <div>
                <h3 class="modal-title">Card Payment</h3>
                <p class="modal-subtitle">Process payment using the POS card machine.</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showCardModal.set(false)" aria-label="Close modal">✕</button>
          </div>

          <div class="modal-body text-center">
            <!-- POS terminal icon illustration -->
            <div class="pos-icon-circle">
              <span class="material-symbols-outlined pos-machine-glyph" aria-hidden="true">point_of_sale</span>
            </div>

            <h3 class="pos-ready-title">Ready for Card Payment</h3>
            <p class="pos-ready-subtitle">Collect ₹{{ paymentDueAmount() }} using the POS card machine.</p>

            <!-- 3 Instructions steps -->
            <div class="pos-instructions-card">
              <div class="pos-step-row">
                <div class="pos-step-badge">1</div>
                <div class="pos-step-text">Insert / Tap / Swipe the customer's card on the POS machine.</div>
              </div>
              <div class="pos-step-row">
                <div class="pos-step-badge">2</div>
                <div class="pos-step-text">Complete the payment on the terminal.</div>
              </div>
              <div class="pos-step-row">
                <div class="pos-step-badge">3</div>
                <div class="pos-step-text">Once the payment is successful, click "Confirm Payment" below.</div>
              </div>
            </div>

            <!-- Amount & Order ID box -->
            <div class="pos-meta-two-cards">
              <div class="pos-meta-box">
                <span class="pos-m-lbl">Amount to Collect</span>
                <span class="pos-m-val-orange">₹{{ paymentDueAmount() }}</span>
              </div>
              <div class="pos-meta-box">
                <span class="pos-m-lbl">Order ID</span>
                <span class="pos-m-val">SALE-00251</span>
              </div>
            </div>
          </div>

          <div class="modal-footer modal-footer-split">
            <button class="btn-confirm-orange modal-cta-expand" type="button" (click)="completeCardPayment()">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">check_circle</span>
              <span>Confirm Payment</span>
            </button>
            <button class="btn-cancel" type="button" (click)="showCardModal.set(false)">
              Cancel
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 5: CREATE HORECA / B2B ORDERS (IMAGE 1) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'horeca_b2b'" class="view-content fade-in horeca-view">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
            </div>
            <div class="title-group">
              <h1 class="page-title">Create HORECA / B2B Orders</h1>
              <p class="page-subtitle">Create a new order for hotel, restaurant, catering or B2B customers.</p>
            </div>
          </div>

          <div class="header-right">
            <span class="step-badge">STEP 1 OF 2</span>
            <button class="back-link-btn" type="button" (click)="goBackFromSubView()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>{{ fromDashboard() ? 'Back to Dashboard' : 'Back' }}</span>
            </button>
          </div>
        </header>

        <div class="horeca-form-grid">
          <div class="horeca-left-col">
            <div class="form-card">
              <h3 class="form-card-title">Business Details</h3>
              <div class="field-block">
                <label class="form-field-lbl">Existing business (tap to prefill)</label>
                <div class="select-field-box">
                  <select
                    class="field-native-select"
                    [ngModel]="horecaBusinessPrefill()"
                    (ngModelChange)="onSelectExistingBusiness($event)"
                  >
                    <option value="">Select existing business...</option>
                    <option value="Hilltop Resort & Restaurant">Hilltop Resort &amp; Restaurant</option>
                    <option value="Hotel Nilgiri Heritage">Hotel Nilgiri Heritage</option>
                    <option value="Green Valley Catering">Green Valley Catering</option>
                    <option value="Ooty Fresh Mart">Ooty Fresh Mart</option>
                  </select>
                  <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
                </div>
              </div>

              <div class="field-block">
                <label class="form-field-lbl">Business Type <span class="req-star">*</span></label>
                <div class="segmented-pills-row">
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaBusinessType() === 'Hotel'"
                    (click)="horecaBusinessType.set('Hotel')"
                  >
                    Hotel
                  </button>
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaBusinessType() === 'Restaurant'"
                    (click)="horecaBusinessType.set('Restaurant')"
                  >
                    Restaurant
                  </button>
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaBusinessType() === 'Catering'"
                    (click)="horecaBusinessType.set('Catering')"
                  >
                    Catering
                  </button>
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaBusinessType() === 'B2B'"
                    (click)="horecaBusinessType.set('B2B')"
                  >
                    B2B
                  </button>
                </div>
              </div>

              <div class="field-block">
                <label class="form-field-lbl">Business Name <span class="req-star">*</span></label>
                <input
                  type="text"
                  class="text-input-field"
                  placeholder="e.g. Hilltop Resort & Restaurant"
                  [(ngModel)]="horecaBusinessName"
                />
              </div>

              <div class="two-fields-row">
                <div class="field-block">
                  <label class="form-field-lbl">Contact Person <span class="req-star">*</span></label>
                  <input
                    type="text"
                    class="text-input-field"
                    placeholder="Name"
                    [(ngModel)]="horecaContactPerson"
                  />
                </div>
                <div class="field-block">
                  <label class="form-field-lbl">Phone <span class="req-star">*</span></label>
                  <input
                    type="text"
                    class="text-input-field"
                    placeholder="10-digit mobile number"
                    [(ngModel)]="horecaPhone"
                  />
                </div>
              </div>
            </div>

            <div class="form-card">
              <h3 class="form-card-title">Payment</h3>
              <div class="field-block" style="margin-bottom: 0;">
                <label class="form-field-lbl">Expected Payment Method</label>
                <div class="segmented-pills-row">
                  <button
                    type="button"
                    class="seg-pill-orange"
                    [class.active-solid]="horecaPaymentMethod() === 'Bank Transfer'"
                    (click)="horecaPaymentMethod.set('Bank Transfer')"
                  >
                    Bank Transfer
                  </button>
                  <button
                    type="button"
                    class="seg-pill-orange"
                    [class.active-solid]="horecaPaymentMethod() === 'UPI'"
                    (click)="horecaPaymentMethod.set('UPI')"
                  >
                    UPI
                  </button>
                  <button
                    type="button"
                    class="seg-pill-orange"
                    [class.active-solid]="horecaPaymentMethod() === 'Cash'"
                    (click)="horecaPaymentMethod.set('Cash')"
                  >
                    Cash
                  </button>
                </div>
              </div>
            </div>

            <div class="form-card">
              <h3 class="form-card-title">Notes</h3>
              <textarea
                class="notes-textarea"
                rows="3"
                placeholder="Optional - special instructions"
                [(ngModel)]="horecaNotes"
              ></textarea>
            </div>
          </div>

          <div class="horeca-right-col">
            <div class="form-card">
              <h3 class="form-card-title">Fulfilment</h3>
              <div class="field-block">
                <label class="form-field-lbl">Fulfilling Warehouse <span class="req-star">*</span></label>
                <div class="segmented-pills-row">
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaWarehouse() === 'Ooty'"
                    (click)="horecaWarehouse.set('Ooty')"
                  >
                    Ooty
                  </button>
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaWarehouse() === 'Coonoor'"
                    (click)="horecaWarehouse.set('Coonoor')"
                  >
                    Coonoor
                  </button>
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaWarehouse() === 'Kotagiri'"
                    (click)="horecaWarehouse.set('Kotagiri')"
                  >
                    Kotagiri
                  </button>
                  <button
                    type="button"
                    class="seg-pill"
                    [class.selected]="horecaWarehouse() === 'Gudalur Market'"
                    (click)="horecaWarehouse.set('Gudalur Market')"
                  >
                    Gudalur Market
                  </button>
                </div>
              </div>

              <div class="field-block">
                <label class="form-field-lbl">Fulfilment Mode <span class="req-star">*</span></label>
                <div class="fulfilment-mode-switch">
                  <button
                    type="button"
                    class="mode-switch-btn"
                    [class.active]="horecaFulfilmentMode() === 'Delivery'"
                    (click)="horecaFulfilmentMode.set('Delivery')"
                  >
                    Delivery
                  </button>
                  <button
                    type="button"
                    class="mode-switch-btn"
                    [class.active]="horecaFulfilmentMode() === 'Pickup'"
                    (click)="horecaFulfilmentMode.set('Pickup')"
                  >
                    Pickup
                  </button>
                </div>
              </div>

              <div class="field-block">
                <label class="form-field-lbl">Required Delivery Date <span class="req-star">*</span></label>
                <div class="date-input-wrap">
                  <input
                    type="date"
                    class="text-input-field date-field"
                    [(ngModel)]="horecaDeliveryDate"
                  />
                </div>
              </div>

              <div class="field-block" *ngIf="horecaFulfilmentMode() === 'Delivery'" style="margin-bottom: 0;">
                <label class="form-field-lbl">Delivery Address <span class="req-star">*</span></label>
                <textarea
                  rows="2"
                  class="notes-textarea"
                  placeholder="Street, area, landmark"
                  [(ngModel)]="horecaDeliveryAddress"
                ></textarea>
              </div>
            </div>

            <div class="form-card order-items-card">
              <div class="order-items-card-header">
                <h3 class="form-card-title" style="margin: 0;">Order Items <span class="req-star">*</span></h3>
                <button *ngIf="horecaItems().length > 0" type="button" class="btn-add-item-sm" (click)="openAddHorecaItemModal()">
                  + Add Item
                </button>
              </div>

              <div *ngIf="horecaItems().length === 0" class="empty-items-box">
                <span class="material-symbols-outlined empty-items-mat" aria-hidden="true">shopping_cart</span>
                <p class="empty-items-text">No items added yet</p>
                <button type="button" class="btn-add-item" (click)="openAddHorecaItemModal()">
                  + Add Item
                </button>
              </div>

              <div *ngIf="horecaItems().length > 0" class="items-filled-list">
                <table class="tohfa-table">
                  <thead>
                    <tr>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>QTY</th>
                      <th>UNIT PRICE</th>
                      <th>AMOUNT</th>
                      <th class="text-right"></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let item of horecaItems()">
                      <td class="cell-bold-ink">{{ item.product }}</td>
                      <td>
                        <span class="grade-pill" [class.g1]="item.grade === 'Grade 1'" [class.g2]="item.grade === 'Grade 2'" [class.g3]="item.grade === 'Grade 3'">{{ item.grade }}</span>
                      </td>
                      <td>{{ item.quantity }} KG</td>
                      <td>₹{{ item.unitPrice | number:'1.2-2' }}</td>
                      <td class="cell-total font-bold">₹{{ item.amount | number:'1.2-2' }}</td>
                      <td class="text-right">
                        <button type="button" class="icon-trash-btn" title="Remove item" (click)="removeHorecaItem(item.id)">✕</button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>

        <div class="horeca-bottom-bar">
          <div class="bar-left-summary">
            <span class="material-symbols-outlined bar-cart-mat" aria-hidden="true">shopping_cart</span>
            <span class="bar-items-count">{{ horecaItems().length }} {{ horecaItems().length === 1 ? 'item' : 'items' }}</span>
            <span class="bar-divider"></span>
            <span class="bar-total-amount">₹{{ horecaTotalAmount() | number }}</span>
          </div>

          <div class="bar-right-action">
            <button
              class="btn-review-order"
              type="button"
              (click)="openReviewOrderModal()"
            >
              <span class="material-symbols-outlined" aria-hidden="true">assignment</span>
              <span>Review Order</span>
            </button>
          </div>
        </div>
        <div class="screen-id-footer">SA-M8-S03 · Create HORECA / B2B Orders</div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 6: PURCHASE & SALES ORDERS -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'orders'" class="view-content fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="8" cy="21" r="1"></circle>
                <circle cx="19" cy="21" r="1"></circle>
                <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"></path>
              </svg>
            </div>
            <div class="title-group">
              <h1 class="page-title">Purchase &amp; Sales Orders</h1>
              <p class="page-subtitle">Track approved farmer purchases and customer sales orders.</p>
            </div>
          </div>
          <div class="header-right">
            <button class="back-link-btn" type="button" (click)="goBackFromSubView()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dashboard</span>
            </button>
          </div>
        </header>

        <!-- 5 KPI Cards Component -->
        <section class="orders-kpis-grid">
          <tohfa-kpi-card
            label="Purchase Orders"
            [value]="countPurchaseOrders()"
            icon="storefront"
            tone="amber"
            layout="horizontal"
            [clickable]="true"
            [active]="orderTab() === 'Purchase' && orderStatusFilter() === 'All Status'"
            (cardClick)="selectOrdersKpiTab('Purchase')"
          ></tohfa-kpi-card>

          <tohfa-kpi-card
            label="Sales Orders"
            [value]="countSalesOrders()"
            icon="shopping_cart"
            tone="purple"
            layout="horizontal"
            [clickable]="true"
            [active]="orderTab() === 'Sales' && orderStatusFilter() === 'All Status'"
            (cardClick)="selectOrdersKpiTab('Sales')"
          ></tohfa-kpi-card>

          <tohfa-kpi-card
            label="Pending Packing"
            [value]="countPendingPacking()"
            icon="inventory_2"
            tone="warn"
            layout="horizontal"
            [clickable]="true"
            [active]="orderStatusFilter() === 'Pending Packing'"
            (cardClick)="selectOrdersKpiStatus('Pending Packing')"
          ></tohfa-kpi-card>

          <tohfa-kpi-card
            label="Ready"
            [value]="countReady()"
            icon="check_circle"
            tone="info"
            layout="horizontal"
            [clickable]="true"
            [active]="orderStatusFilter() === 'Ready'"
            (cardClick)="selectOrdersKpiStatus('Ready')"
          ></tohfa-kpi-card>

          <tohfa-kpi-card
            label="Delivered"
            [value]="countDelivered()"
            icon="local_shipping"
            tone="ok"
            layout="horizontal"
            [clickable]="true"
            [active]="orderStatusFilter() === 'Delivered'"
            (cardClick)="selectOrdersKpiStatus('Delivered')"
          ></tohfa-kpi-card>
        </section>

        <!-- 3 Tab Pills -->
        <div class="orders-tab-pills">
          <button
            class="tab-pill"
            [class.active]="orderTab() === 'All'"
            (click)="orderTab.set('All'); orderTypeFilter.set('All'); orderPage.set(1)"
          >
            All Orders
          </button>
          <button
            class="tab-pill"
            [class.active]="orderTab() === 'Purchase'"
            (click)="orderTab.set('Purchase'); orderTypeFilter.set('Purchase'); orderPage.set(1)"
          >
            Purchase Orders
          </button>
          <button
            class="tab-pill"
            [class.active]="orderTab() === 'Sales'"
            (click)="orderTab.set('Sales'); orderTypeFilter.set('Sales'); orderPage.set(1)"
          >
            Sales Orders
          </button>
        </div>

        <!-- Filter Toolbar Card -->
        <div class="orders-filter-toolbar-card">
          <div class="filter-search-box">
            <svg class="search-icon-svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              type="text"
              class="filter-search-input"
              placeholder="Search PO / SO ID, farmer, customer, product..."
              [ngModel]="ordersSearchQuery()"
              (ngModelChange)="ordersSearchQuery.set($event)"
            />
          </div>

          <div class="filter-controls-row">
            <div class="filter-control-item">
              <label class="filter-lbl">Order Type</label>
              <div class="select-wrapper">
                <select
                  class="filter-select-input"
                  [ngModel]="orderTypeFilter()"
                  (ngModelChange)="orderTypeFilter.set($event)"
                >
                  <option value="All">All</option>
                  <option value="Purchase">Purchase</option>
                  <option value="Sales">Sales</option>
                </select>
                <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-control-item">
              <label class="filter-lbl">Status</label>
              <div class="select-wrapper">
                <select
                  class="filter-select-input"
                  [ngModel]="orderStatusFilter()"
                  (ngModelChange)="orderStatusFilter.set($event)"
                >
                  <option value="All Status">All Status</option>
                  <option value="PO Created">PO Created</option>
                  <option value="Received">Received</option>
                  <option value="Completed">Completed</option>
                  <option value="New">New</option>
                  <option value="Pending Packing">Pending Packing</option>
                  <option value="Ready">Ready</option>
                  <option value="Out for Delivery">Out for Delivery</option>
                  <option value="Delivered">Delivered</option>
                </select>
                <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-control-item date-item">
              <label class="filter-lbl">Date Range</label>
              <div class="date-picker-box">
                <span class="material-symbols-outlined cal-icon" aria-hidden="true">calendar_today</span>
                <span class="date-text">{{ orderDateRange() }}</span>
              </div>
            </div>

            <div class="filter-control-item">
              <label class="filter-lbl">Delivery Type</label>
              <div class="select-wrapper">
                <select
                  class="filter-select-input"
                  [ngModel]="orderDeliveryFilter()"
                  (ngModelChange)="orderDeliveryFilter.set($event)"
                >
                  <option value="All">All</option>
                  <option value="Warehouse Purchase">Warehouse Purchase</option>
                  <option value="Direct Pickup">Direct Pickup</option>
                  <option value="Home Delivery">Home Delivery</option>
                </select>
                <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-control-item">
              <label class="filter-lbl">Warehouse</label>
              <div class="select-wrapper">
                <select
                  class="filter-select-input"
                  [ngModel]="orderWarehouseFilter()"
                  (ngModelChange)="orderWarehouseFilter.set($event)"
                >
                  <option value="Coonoor Warehouse">Coonoor Warehouse</option>
                  <option value="Ooty Warehouse">Ooty Warehouse</option>
                  <option value="Kotagiri Warehouse">Kotagiri Warehouse</option>
                </select>
                <span class="material-symbols-outlined select-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-btn-group">
              <button type="button" class="btn-apply-filters" (click)="applyOrderFilters()">
                <span class="material-symbols-outlined btn-icon" aria-hidden="true">filter_list</span>
                <span>Apply Filters</span>
              </button>
              <button type="button" class="btn-reset-filters" (click)="resetOrderFilters()">
                <span class="material-symbols-outlined btn-icon" aria-hidden="true">restart_alt</span>
                <span>Reset</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Information Banner -->
        <div class="orders-info-banner">
          <span class="material-symbols-outlined info-circle-icon" aria-hidden="true">info</span>
          <span class="info-banner-text">Purchase Orders are created only after a farmer's produce listing is approved. Sales Orders track customer orders through packing and fulfillment.</span>
        </div>

        <!-- Orders Table Card with Pagination -->
        <div class="orders-table-card">
          <div class="table-responsive">
            <table class="tohfa-table orders-main-table">
              <thead>
                <tr>
                  <th>ORDER ID</th>
                  <th>TYPE</th>
                  <th>FARMER / CUSTOMER</th>
                  <th>PRODUCT &amp; GRADE</th>
                  <th>QUANTITY</th>
                  <th>UNIT PRICE</th>
                  <th>TOTAL</th>
                  <th>ORDER DATE</th>
                  <th>FULFILMENT</th>
                  <th>STATUS</th>
                  <th class="text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let ord of pagedOrders()">
                  <td class="cell-id" (click)="openOrderDetail(ord)">{{ ord.id }}</td>
                  <td>
                    <span
                      class="type-pill"
                      [class.type-purchase]="ord.type === 'Purchase'"
                      [class.type-sales]="ord.type === 'Sales'"
                    >
                      {{ ord.type }}
                    </span>
                  </td>
                  <td class="cell-party">{{ ord.party }}</td>
                  <td class="cell-product">{{ ord.product }} · {{ ord.grade }}</td>
                  <td class="cell-qty">{{ ord.quantity }}</td>
                  <td class="cell-unit-price">₹{{ ord.unitPrice | number:'1.2-2' }}/kg</td>
                  <td class="cell-total">₹{{ ord.total | number:'1.2-2' }}</td>
                  <td class="cell-date">{{ ord.orderDate }}</td>
                  <td class="cell-fulfilment">
                    <div class="fulfilment-wrap">
                      <span class="material-symbols-outlined fulfilment-icon" aria-hidden="true">{{ ord.fulfilment === 'Home Delivery' ? 'local_shipping' : 'storefront' }}</span>
                      <span>{{ ord.fulfilment }}</span>
                    </div>
                  </td>
                  <td>
                    <span class="status-badge" [ngClass]="getDetailedStatusClass(ord.status)">
                      {{ ord.status }}
                    </span>
                  </td>
                  <td class="text-right cell-actions-links">
                    <button class="text-link-orange" (click)="openOrderDetail(ord)">View</button>
                    <span class="link-divider">|</span>
                    <button class="text-link-orange" (click)="openManageOrder(ord)">Manage</button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Bottom Pagination Bar -->
          <div class="orders-pagination-bar">
            <div class="pagination-info">Showing {{ orderPageStartIndex() }}–{{ orderPageEndIndex() }} of {{ filteredOrders().length }} orders</div>
            <div class="pagination-controls">
              <button type="button" class="page-nav-btn" [disabled]="orderPage() === 1" (click)="setOrderPage(orderPage() - 1)">&lt;</button>
              <button
                type="button"
                *ngFor="let p of orderPages()"
                class="page-num-btn"
                [class.active]="orderPage() === p"
                (click)="setOrderPage(p)"
              >
                {{ p }}
              </button>
              <button type="button" class="page-nav-btn" [disabled]="orderPage() === 3" (click)="setOrderPage(orderPage() + 1)">&gt;</button>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 7: MARKET DAY SALES (REUSABLE CARD COMPONENTS) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'market_day_sales'" class="view-content fade-in market-day-view">
        <!-- Page Header -->
        <header class="page-top-header market-header">
          <div class="header-left">
            <div class="page-icon-badge market-badge">
              <span class="material-symbols-outlined" aria-hidden="true">storefront</span>
            </div>
            <div class="title-group">
              <h1 class="page-title">Market Day Sales</h1>
              <div class="warehouse-subtitle-pill">
                <span class="material-symbols-outlined wh-home-icon" aria-hidden="true">warehouse</span>
                <select
                  class="warehouse-inline-select"
                  [ngModel]="selectedWarehouse()"
                  (ngModelChange)="selectedWarehouse.set($event)"
                >
                  <option value="Coonoor Warehouse">Coonoor Warehouse</option>
                  <option value="Ooty Central Warehouse">Ooty Central Warehouse</option>
                  <option value="Kotagiri Sub-Warehouse">Kotagiri Sub-Warehouse</option>
                </select>
                <span class="material-symbols-outlined wh-chevron" aria-hidden="true">expand_more</span>
              </div>
            </div>
          </div>

          <div class="header-right">
            <button class="back-link-btn" type="button" (click)="goBackFromSubView()">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dashboard</span>
            </button>
          </div>
        </header>

        <!-- Active Market Day Banner -->
        <div class="market-active-banner-card">
          <div class="banner-title-left">
            <div class="banner-cal-chip">
              <span class="material-symbols-outlined" aria-hidden="true">calendar_month</span>
            </div>
            <div>
              <div class="banner-title-text">Market Day · 24 Sep 2026</div>
              <div class="banner-sub-text">Active live market session · {{ selectedWarehouse() }}</div>
            </div>
          </div>
          <div class="banner-badge-right">
            <span class="active-green-badge">
              <span class="status-dot"></span> Active
            </span>
          </div>
        </div>

        <!-- 3 KPI Cards Row (Horizontal KPI Card Component) -->
        <section class="market-kpis-grid">
          <tohfa-kpi-card
            label="Sales"
            value="₹7,850"
            icon="shopping_cart"
            tone="amber"
            layout="horizontal"
          ></tohfa-kpi-card>

          <tohfa-kpi-card
            label="Transactions"
            value="42"
            icon="receipt_long"
            tone="amber"
            layout="horizontal"
          ></tohfa-kpi-card>

          <tohfa-kpi-card
            label="Qty Sold"
            value="186 KG"
            icon="inventory_2"
            tone="amber"
            layout="horizontal"
          ></tohfa-kpi-card>
        </section>

        <!-- Quick Actions (Inline Action Card Component) -->
        <div class="market-quick-actions-section">
          <h2 class="section-title">Quick Actions</h2>
          <div class="market-qa-grid">
            <tohfa-action-card
              label="New Market Sale"
              icon="add_circle"
              layout="inline"
              (actionClick)="openNewMarketSale()"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Sales History"
              icon="history"
              layout="inline"
              (actionClick)="scrollToMarketTransactions()"
            ></tohfa-action-card>
          </div>
        </div>

        <!-- Middle 2-Column Section (Section Card Components) -->
        <div class="market-two-cols-grid">
          <tohfa-section-card title="Market Product Availability" icon="inventory_2" headerTone="peach" [noPadding]="true">
            <div class="card-table-wrapper">
              <table class="tohfa-table market-avail-table">
                <thead>
                  <tr>
                    <th>PRODUCT</th>
                    <th>GRADE</th>
                    <th class="text-right">AVAILABLE QUANTITY</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let p of marketProducts()">
                    <td class="font-bold-ink">{{ p.name }}</td>
                    <td class="cell-grade">
                      <span class="grade-pill" [class.g1]="p.grade === 'Grade 1'" [class.g2]="p.grade === 'Grade 2'">{{ p.grade }}</span>
                    </td>
                    <td class="text-right font-bold-ink">{{ p.remainingStock }} KG</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </tohfa-section-card>

          <tohfa-section-card title="Market Summary" icon="bar_chart" headerTone="peach" [noPadding]="true">
            <div class="market-summary-wrap">
              <div class="summary-body-rows">
                <div class="sum-row">
                  <span class="sum-k">Total Sales</span>
                  <span class="sum-v font-bold">₹7,850</span>
                </div>
                <div class="sum-row">
                  <span class="sum-k">Transactions</span>
                  <span class="sum-v font-bold">42</span>
                </div>
                <div class="sum-row">
                  <span class="sum-k">Cash</span>
                  <span class="sum-v font-bold">₹3,200</span>
                </div>
                <div class="sum-row">
                  <span class="sum-k">UPI</span>
                  <span class="sum-v font-bold">₹4,650</span>
                </div>
              </div>
              <button type="button" class="previous-market-days-row" (click)="showPreviousMarketDays()">
                <div class="prev-left">
                  <span class="material-symbols-outlined clock-icon" aria-hidden="true">history</span>
                  <span>Previous Market Days</span>
                </div>
                <span class="material-symbols-outlined prev-arrow" aria-hidden="true">arrow_forward</span>
              </button>
            </div>
          </tohfa-section-card>
        </div>

        <!-- Bottom: Market Transactions Card -->
        <div class="transactions-section-wrap" id="market-transactions-section">
          <tohfa-section-card title="Market Transactions" icon="receipt_long" headerTone="peach" [noPadding]="true">
            <!-- Search and Filter Toolbar -->
            <div class="market-tx-toolbar">
              <div class="tx-search-box">
                <span class="material-symbols-outlined tx-search-icon" aria-hidden="true">search</span>
                <input
                  type="text"
                  class="tx-search-input"
                  placeholder="Search by Sale ID, Product..."
                  [ngModel]="marketSearchQuery()"
                  (ngModelChange)="marketSearchQuery.set($event); marketPage.set(1)"
                />
              </div>

              <div class="tx-filters-group">
                <div class="tx-select-wrap">
                  <select
                    class="tx-select"
                    [ngModel]="marketProductFilter()"
                    (ngModelChange)="marketProductFilter.set($event); marketPage.set(1)"
                  >
                    <option value="All Products">All Products</option>
                    <option value="Tomato">Tomato</option>
                    <option value="Carrot">Carrot</option>
                    <option value="Beans">Beans</option>
                  </select>
                  <span class="material-symbols-outlined tx-chevron" aria-hidden="true">expand_more</span>
                </div>

                <div class="tx-select-wrap">
                  <select
                    class="tx-select"
                    [ngModel]="marketStatusFilter()"
                    (ngModelChange)="marketStatusFilter.set($event); marketPage.set(1)"
                  >
                    <option value="All Payment Status">All Payment Status</option>
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                  </select>
                  <span class="material-symbols-outlined tx-chevron" aria-hidden="true">expand_more</span>
                </div>

                <div class="tx-select-wrap size-wrap">
                  <select
                    class="tx-select"
                    [ngModel]="marketPageSize()"
                    (ngModelChange)="marketPageSize.set(+$event); marketPage.set(1)"
                  >
                    <option [ngValue]="10">10</option>
                    <option [ngValue]="20">20</option>
                    <option [ngValue]="50">50</option>
                  </select>
                  <span class="material-symbols-outlined tx-chevron" aria-hidden="true">expand_more</span>
                </div>
              </div>
            </div>

            <!-- Transactions Table -->
            <div class="card-table-wrapper">
              <table class="tohfa-table market-tx-table">
                <thead>
                  <tr>
                    <th>SALE ID</th>
                    <th>PRODUCT</th>
                    <th>QUANTITY</th>
                    <th>AMOUNT</th>
                    <th>PAYMENT STATUS</th>
                    <th>DATE</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let tx of pagedMarketTransactions()" class="clickable-row" (click)="viewMarketTransaction(tx)">
                    <td class="tx-id-cell font-bold-ink">{{ tx.saleId }}</td>
                    <td class="tx-prod-cell">{{ tx.product }}</td>
                    <td class="tx-qty-cell font-bold-ink">{{ tx.quantity }} KG</td>
                    <td class="tx-amt-cell font-bold-ink">₹{{ tx.amount }}</td>
                    <td>
                      <span
                        class="tx-status-pill"
                        [class.status-paid-pill]="tx.paymentStatus === 'Paid'"
                        [class.status-pending-pill]="tx.paymentStatus === 'Pending'"
                      >
                        {{ tx.paymentStatus }}
                      </span>
                    </td>
                    <td class="tx-date-cell">{{ tx.date }}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Pagination Bar -->
            <div class="market-pagination-bar">
              <div class="pagination-info">Showing {{ marketPageStartIndex() }} – {{ marketPageEndIndex() }} of {{ filteredMarketTransactions().length }} transactions</div>
              <div class="pagination-controls">
                <button
                  type="button"
                  class="page-nav-btn prev-btn"
                  [disabled]="marketPage() === 1"
                  (click)="setMarketPage(marketPage() - 1)"
                >
                  &lt; Previous
                </button>
                <button
                  type="button"
                  *ngFor="let p of marketPages()"
                  class="page-num-btn"
                  [class.active]="marketPage() === p"
                  (click)="setMarketPage(p)"
                >
                  {{ p }}
                </button>
                <button
                  type="button"
                  class="page-nav-btn next-btn"
                  [disabled]="marketPage() === marketTotalPages()"
                  (click)="setMarketPage(marketPage() + 1)"
                >
                  Next &gt;
                </button>
              </div>
            </div>
          </tohfa-section-card>
        </div>
      </div>

      <!-- MODAL: Attention Detail & Previous Market Days -->
      <div *ngIf="activeAttentionModal()" class="modal-backdrop fade-in" (click)="activeAttentionModal.set(null)">
        <div class="modal-card attention-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-badge" style="background: #FDF3DC; color: #C98A02;">
                <span class="material-symbols-outlined" aria-hidden="true">{{ getAttentionIcon(activeAttentionModal()!.type) }}</span>
              </div>
              <div>
                <h3 class="modal-title">{{ activeAttentionModal()!.title }}</h3>
                <p class="modal-subtitle">{{ activeAttentionModal()!.subtitle }}</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="activeAttentionModal.set(null)">✕</button>
          </div>
          <div class="modal-body">
            <div class="att-detail-list">
              <div class="att-detail-row" *ngFor="let d of activeAttentionModal()!.details">
                <span class="material-symbols-outlined att-detail-bullet" aria-hidden="true">error_outline</span>
                <span>{{ d }}</span>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn-outline-modal" type="button" (click)="activeAttentionModal.set(null)">Close</button>
            <button class="btn-confirm-orange" type="button" (click)="activeAttentionModal.set(null); openAllOrdersFromDashboard()">View Orders</button>
          </div>
        </div>
      </div>

      <div *ngIf="showPreviousMarketDaysModal()" class="modal-backdrop fade-in" (click)="showPreviousMarketDaysModal.set(false)">
        <div class="modal-card prev-market-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-badge" style="background: #FBEEDE; color: #8A4E15;">
                <span class="material-symbols-outlined" aria-hidden="true">history</span>
              </div>
              <div>
                <h3 class="modal-title">Previous Market Days</h3>
                <p class="modal-subtitle">{{ selectedWarehouse() }} session history</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showPreviousMarketDaysModal.set(false)">✕</button>
          </div>
          <div class="modal-body">
            <div class="prev-days-list">
              <div class="prev-day-row" *ngFor="let day of previousMarketDays()">
                <div>
                  <div class="pdr-date">{{ day.date }}</div>
                  <div class="pdr-meta">{{ day.transactions }} txns · {{ day.qtySold }}</div>
                </div>
                <div class="pdr-right">
                  <div class="pdr-sales">{{ day.sales }}</div>
                  <span class="status-badge status-completed">Closed</span>
                </div>
              </div>
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn-outline-modal" type="button" (click)="showPreviousMarketDaysModal.set(false)">Close</button>
          </div>
        </div>
      </div>

      <!-- MODAL: ADD ITEM TO HORECA ORDER (IMAGE 2) -->
      <div *ngIf="showAddHorecaItemModal()" class="modal-backdrop fade-in" (click)="showAddHorecaItemModal.set(false)">
        <div class="modal-card add-horeca-item-modal" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
              </div>
              <h3 class="modal-title">Add Item</h3>
            </div>
            <button class="modal-close-btn" type="button" (click)="showAddHorecaItemModal.set(false)">✕</button>
          </div>

          <div class="modal-body">
            <!-- Product Dropdown matching Image 2 -->
            <div class="add-item-field">
              <label class="add-item-lbl">Product</label>
              <div class="searchable-select-box" [class.open]="productDropdownOpen()" (click)="productDropdownOpen.set(!productDropdownOpen()); gradeDropdownOpen.set(false)">
                <span class="material-symbols-outlined ssb-icon" aria-hidden="true">search</span>
                <div class="ssb-text-col">
                  <span class="ssb-placeholder">Search or select product</span>
                  <span class="ssb-val">{{ addHorecaProduct() }}</span>
                </div>
                <span class="material-symbols-outlined ssb-chevron" aria-hidden="true">expand_more</span>
              </div>

              <div *ngIf="productDropdownOpen()" class="ssb-dropdown-menu">
                <button
                  type="button"
                  *ngFor="let prod of horecaCatalogProducts"
                  class="ssb-option-row"
                  [class.selected]="addHorecaProduct() === prod.name"
                  (click)="selectHorecaModalProduct(prod.name)"
                >
                  <span>{{ prod.name }}</span>
                  <span *ngIf="addHorecaProduct() === prod.name" class="material-symbols-outlined ssb-check" aria-hidden="true">check</span>
                </button>
              </div>
            </div>

            <!-- Grade Dropdown matching Image 2 -->
            <div class="add-item-field">
              <label class="add-item-lbl">Grade</label>
              <div class="searchable-select-box" [class.open]="gradeDropdownOpen()" (click)="gradeDropdownOpen.set(!gradeDropdownOpen()); productDropdownOpen.set(false)">
                <span class="material-symbols-outlined ssb-icon" aria-hidden="true">search</span>
                <div class="ssb-text-col">
                  <span class="ssb-placeholder">Search or select grade</span>
                  <span class="ssb-val">{{ addHorecaGrade() }}</span>
                </div>
                <span class="material-symbols-outlined ssb-chevron" aria-hidden="true">expand_more</span>
              </div>

              <div *ngIf="gradeDropdownOpen()" class="ssb-dropdown-menu">
                <button
                  type="button"
                  *ngFor="let g of ['Grade 1', 'Grade 2', 'Grade 3']"
                  class="ssb-option-row"
                  [class.selected]="addHorecaGrade() === g"
                  (click)="addHorecaGrade.set(g); gradeDropdownOpen.set(false)"
                >
                  <span>{{ g }}</span>
                  <span *ngIf="addHorecaGrade() === g" class="material-symbols-outlined ssb-check" aria-hidden="true">check</span>
                </button>
              </div>
            </div>

            <!-- Quantity Stepper matching Image 2 -->
            <div class="add-item-field">
              <label class="add-item-lbl">Quantity (KG)</label>
              <div class="qty-stepper-row">
                <button type="button" class="qty-circle-btn" (click)="adjustHorecaModalQty(-1)">−</button>
                <span class="qty-display-val">{{ addHorecaQty() }} KG</span>
                <button type="button" class="qty-circle-btn" (click)="adjustHorecaModalQty(1)">+</button>
              </div>
            </div>

            <!-- Price Summary Box matching Image 2 -->
            <div class="add-item-price-box">
              <div class="aip-row">
                <span class="aip-lbl">Unit price (configured)</span>
                <span class="aip-val">₹{{ getHorecaModalUnitPrice() }}/kg</span>
              </div>
              <div class="aip-divider"></div>
              <div class="aip-row">
                <span class="aip-total-lbl">Line total</span>
                <span class="aip-total-val">₹{{ getHorecaModalUnitPrice() * addHorecaQty() }}</span>
              </div>
            </div>
          </div>

          <div class="modal-footer add-item-footer">
            <button class="btn-add-to-order-outline" type="button" (click)="confirmAddHorecaItem()">
              <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
              <span>Add to Order</span>
            </button>
            <button class="btn-cancel-plain" type="button" (click)="showAddHorecaItemModal.set(false)">
              Cancel
            </button>
          </div>
        </div>
      </div>

      <!-- MODAL: REVIEW ORDER (STEP 2 OF 2 - IMAGE 3) -->
      <div *ngIf="showReviewOrderModal()" class="modal-backdrop fade-in" (click)="showReviewOrderModal.set(false)">
        <div class="modal-card review-order-modal" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
              </div>
              <div>
                <h3 class="modal-title">Review Order</h3>
                <p class="modal-subtitle">Review the order details before placing the order.</p>
              </div>
            </div>
            <div class="header-right-badges">
              <span class="step-badge">STEP 2 OF 2</span>
              <button class="modal-close-btn" type="button" (click)="showReviewOrderModal.set(false)">✕</button>
            </div>
          </div>

          <div class="modal-body">
            <div class="review-two-cards-grid">
              <div class="review-subcard">
                <h4 class="subcard-title">Review Order</h4>
                <div class="review-info-grid">
                  <div>
                    <span class="info-k">Business</span>
                    <span class="info-v">{{ horecaBusinessName || '—' }}</span>
                  </div>
                  <div>
                    <span class="info-k">Type</span>
                    <span class="info-v font-bold">{{ horecaBusinessType() }}</span>
                  </div>
                  <div>
                    <span class="info-k">Contact</span>
                    <span class="info-v">{{ horecaContactPerson || '—' }}</span>
                  </div>
                  <div>
                    <span class="info-k">Phone</span>
                    <span class="info-v">{{ horecaPhone || '—' }}</span>
                  </div>
                </div>
              </div>

              <div class="review-subcard">
                <h4 class="subcard-title">Fulfilment</h4>
                <div class="review-info-grid">
                  <div>
                    <span class="info-k">Warehouse</span>
                    <span class="info-v font-bold">{{ horecaWarehouse() }}</span>
                  </div>
                  <div>
                    <span class="info-k">Mode</span>
                    <span class="info-v font-bold">{{ horecaFulfilmentMode() }}</span>
                  </div>
                  <div>
                    <span class="info-k">Delivery Date</span>
                    <span class="info-v">{{ horecaDeliveryDate || '—' }}</span>
                  </div>
                  <div>
                    <span class="info-k">Address</span>
                    <span class="info-v">{{ horecaDeliveryAddress || '—' }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="review-items-section">
              <h4 class="subcard-title-peach">Items</h4>
              <div class="table-responsive">
                <table class="tohfa-table review-table">
                  <thead>
                    <tr>
                      <th>S.NO</th>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>QTY</th>
                      <th>UNIT PRICE (₹/KG)</th>
                      <th class="text-right">AMOUNT (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let it of horecaItems(); let idx = index">
                      <td>{{ idx + 1 }}</td>
                      <td>
                        <div class="review-prod-cell">
                          <span class="prod-thumb-dashed">
                            <span class="material-symbols-outlined" aria-hidden="true">eco</span>
                          </span>
                          <span class="cell-bold-ink">{{ it.product }}</span>
                        </div>
                      </td>
                      <td>
                        <span class="grade-pill" [class.g1]="it.grade === 'Grade 1'" [class.g2]="it.grade === 'Grade 2'" [class.g3]="it.grade === 'Grade 3'">{{ it.grade }}</span>
                      </td>
                      <td class="cell-bold-ink">{{ it.quantity }} KG</td>
                      <td>₹{{ it.unitPrice | number:'1.2-2' }}</td>
                      <td class="text-right cell-total font-bold">₹{{ it.amount | number:'1.2-2' }}</td>
                    </tr>
                    <tr *ngIf="horecaItems().length === 0">
                      <td colspan="6" class="empty-review-items-td">
                        No items added yet. Click <strong>Back to Edit</strong> to add products.
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="review-bottom-cards-grid">
              <div class="review-bottom-card">
                <h4 class="subcard-title-peach">Order Total</h4>
                <div class="review-total-body">
                  <span class="total-heading-label">Order Total</span>
                  <span class="total-big-val">₹{{ horecaTotalAmount() | number:'1.2-2' }}</span>
                </div>
              </div>

              <div class="review-bottom-card">
                <h4 class="subcard-title-peach">Payment &amp; Notes</h4>
                <div class="review-payment-body">
                  <div class="notes-split">
                    <div>
                      <span class="notes-k">Payment Method</span>
                      <span class="notes-v font-bold">{{ horecaPaymentMethod() }}</span>
                    </div>
                    <div>
                      <span class="notes-k">Initial Status</span>
                      <span class="notes-v font-bold">Pending</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer review-modal-footer">
            <button class="btn-place-order-wide" type="button" (click)="placeHorecaOrder()">
              <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
              <span>Place Order</span>
            </button>
            <button class="btn-cancel-plain" type="button" (click)="showReviewOrderModal.set(false)">
              Back to Edit
            </button>
          </div>
        </div>
      </div>

      <!-- MODAL: ORDER CREATED (IMAGE 4) -->
      <div *ngIf="showOrderCreatedModal()" class="modal-backdrop fade-in">
        <div class="modal-card order-created-modal">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
              </div>
              <h3 class="modal-title">Order Created</h3>
            </div>
            <button class="modal-close-btn" type="button" (click)="showOrderCreatedModal.set(false)">✕</button>
          </div>

          <div class="modal-body text-center">
            <div class="success-checkmark-circle">
              <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
            </div>
            <h3 class="success-title">Order Created</h3>
            <p class="success-subtitle">Confirmed by the server</p>

            <div class="created-details-card">
              <div class="detail-col">
                <div class="c-item">
                  <span class="c-k">Order ID</span>
                  <span class="c-v font-bold">{{ createdOrderSummary.orderId || '—' }}</span>
                </div>
                <div class="c-item">
                  <span class="c-k">Business</span>
                  <span class="c-v font-bold">{{ createdOrderSummary.business || '—' }}</span>
                </div>
                <div class="c-item">
                  <span class="c-k">Warehouse</span>
                  <span class="c-v font-bold">{{ createdOrderSummary.warehouse }}</span>
                </div>
                <div class="c-item">
                  <span class="c-k">Total</span>
                  <span class="c-v font-bold">₹{{ createdOrderSummary.total | number }}</span>
                </div>
              </div>

              <div class="detail-col">
                <div class="c-item">
                  <span class="c-k">Status</span>
                  <span class="c-v font-bold">{{ createdOrderSummary.status }}</span>
                </div>
                <div class="c-item">
                  <span class="c-k">Mode</span>
                  <span class="c-v font-bold">{{ createdOrderSummary.mode }}</span>
                </div>
                <div class="c-item">
                  <span class="c-k">Items</span>
                  <span class="c-v font-bold">{{ createdOrderSummary.itemsCount }}</span>
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer footer-three-btns">
            <button class="btn-confirm-orange flex-btn" type="button" (click)="viewCreatedOrder()">
              <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
              <span>View Order</span>
            </button>
            <button class="btn-outline-modal flex-btn" type="button" (click)="createAnotherHorecaOrder()">
              <span class="material-symbols-outlined" aria-hidden="true">add</span>
              <span>Create Another</span>
            </button>
            <button class="btn-outline-modal flex-btn" type="button" (click)="showOrderCreatedModal.set(false); openAllOrdersFromDashboard()">
              <span class="material-symbols-outlined" aria-hidden="true">list_alt</span>
              <span>Back to List</span>
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL: SALE CONFIRMATION (IMAGE 1: media_1796015966278_250d55ae.jpg) -->
      <!-- =================================================================== -->
      <div *ngIf="showSaleConfirmationModal()" class="modal-backdrop fade-in" (click)="showSaleConfirmationModal.set(false); navigateTo('orders')">
        <div class="modal-card sale-confirmation-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>
              </div>
              <div>
                <h3 class="modal-title">Sale Confirmation</h3>
                <p class="modal-subtitle">Sale transaction completed successfully.</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showSaleConfirmationModal.set(false); navigateTo('orders')">✕</button>
          </div>

          <div class="modal-body">
            <!-- Green Alert Banner -->
            <div class="sale-completed-green-banner">
              <span class="material-symbols-outlined check-circle-mat" aria-hidden="true">check_circle</span>
              <span class="banner-title-text">Sale Completed</span>
            </div>

            <!-- Sale Information & Customer Grid -->
            <div class="confirm-two-cards-grid">
              <!-- Sale Information -->
              <div class="confirm-subcard">
                <h4 class="confirm-subcard-title">Sale Information</h4>
                <div class="confirm-info-grid-2x2">
                  <div class="ci-item">
                    <span class="ci-lbl">Sale ID</span>
                    <span class="ci-val font-bold">SALE-00251</span>
                  </div>
                  <div class="ci-item">
                    <span class="ci-lbl">Date</span>
                    <span class="ci-val font-bold">24 Sep, 6:35 PM</span>
                  </div>
                  <div class="ci-item">
                    <span class="ci-lbl">Warehouse</span>
                    <span class="ci-val font-bold">Coonoor</span>
                  </div>
                  <div class="ci-item">
                    <span class="ci-lbl">Channel</span>
                    <span class="ci-val font-bold">Direct Sale</span>
                  </div>
                </div>
              </div>

              <!-- Customer -->
              <div class="confirm-subcard">
                <h4 class="confirm-subcard-title">Customer</h4>
                <div class="customer-avatar-row">
                  <div class="customer-avatar-circle">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                      <circle cx="12" cy="7" r="4"></circle>
                    </svg>
                  </div>
                  <div class="customer-avatar-meta">
                    <span class="c-name font-bold">Rajesh Kumar</span>
                    <span class="c-id">CUS-00291</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Products Table Section -->
            <div class="confirm-products-section">
              <h4 class="confirm-subcard-title" style="margin-bottom: 8px;">Products</h4>
              <div class="confirm-table-wrap">
                <table class="confirm-table">
                  <thead>
                    <tr>
                      <th style="width: 50px;">S.NO</th>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>QUANTITY</th>
                      <th style="text-align: right;">AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>1</td>
                      <td>
                        <div class="prod-thumb-name">
                          <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                          <span class="font-bold">Tomato</span>
                        </div>
                      </td>
                      <td><span class="badge-grade1-green">Grade 1</span></td>
                      <td class="font-bold">2 KG</td>
                      <td class="font-bold text-right">₹200</td>
                    </tr>
                    <tr>
                      <td>2</td>
                      <td>
                        <div class="prod-thumb-name">
                          <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                          <span class="font-bold">Carrot</span>
                        </div>
                      </td>
                      <td><span class="badge-grade1-green">Grade 1</span></td>
                      <td class="font-bold">1 KG</td>
                      <td class="font-bold text-right">₹120</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Payment & Invoice bottom cards -->
            <div class="confirm-two-cards-grid" style="margin-top: 14px;">
              <div class="confirm-subcard">
                <h4 class="confirm-subcard-title">Payment</h4>
                <div class="confirm-info-row-3">
                  <div class="ci-item">
                    <span class="ci-lbl">Method</span>
                    <span class="ci-val font-bold">{{ selectedPayMethod() || 'Cash' }}</span>
                  </div>
                  <div class="ci-item">
                    <span class="ci-lbl">Status</span>
                    <span class="badge-paid-pill">Paid</span>
                  </div>
                  <div class="ci-item">
                    <span class="ci-lbl">Amount</span>
                    <span class="ci-val font-bold" style="font-size: 16px;">₹320</span>
                  </div>
                </div>
              </div>

              <div class="confirm-subcard">
                <h4 class="confirm-subcard-title">Invoice</h4>
                <div class="ci-item">
                  <span class="ci-lbl">Invoice Number</span>
                  <span class="ci-val font-bold" style="font-size: 15px;">INV-00251</span>
                </div>
              </div>
            </div>
          </div>

          <div class="modal-footer confirm-split-footer">
            <button class="btn-confirm-orange flex-btn" type="button" (click)="showSaleConfirmationModal.set(false); navigateTo('invoice_detail')">
              <span class="material-symbols-outlined" aria-hidden="true">description</span>
              <span>View Invoice</span>
            </button>
            <button class="btn-outline-modal flex-btn" type="button" (click)="showSaleConfirmationModal.set(false); navigateTo('new_sale')">
              New Sale
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 8: INVOICE DETAIL (IMAGE 2: media_1796015981297_6d6c54cb.jpg) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'invoice_detail' || currentView() === 'invoices'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header" style="justify-content: space-between;">
          <div class="header-left" style="display: flex; align-items: center; gap: 14px;">
            <button class="btn-back-circle" type="button" (click)="goBackFromInvoice()" title="Back" aria-label="Back">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge" style="width: 38px; height: 38px;">
              <span class="material-symbols-outlined" aria-hidden="true">description</span>
            </div>
            <div>
              <h1 class="page-title" style="margin: 0; font-size: 22px;">Invoice Detail</h1>
              <p class="page-subtitle" style="margin: 2px 0 0 0; display: flex; align-items: center; gap: 6px;">
                <span>INV-2026-001245</span>
                <span>•</span>
                <span class="invoice-status-dot-text"><span class="dot-green">●</span> Generated</span>
              </p>
            </div>
          </div>
          <div class="header-right-actions">
            <button class="btn-outline-action" type="button" (click)="showToast('Downloading invoice PDF...')">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">download</span>
              <span>Download</span>
            </button>
            <button class="btn-confirm-orange" type="button" (click)="showToast('Printing invoice...')">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">print</span>
              <span>Print Invoice</span>
            </button>
            <button class="btn-outline-action" type="button" (click)="showToast('Share link copied to clipboard')">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">share</span>
              <span>Share</span>
            </button>
          </div>
        </header>

        <!-- Centered TOHFA Invoice Banner -->
        <div class="invoice-brand-banner">
          <div class="brand-shield-logo">
            <span class="material-symbols-outlined" aria-hidden="true">eco</span>
            <span class="banner-tohfa-text">TOHFA</span>
          </div>
          <div class="banner-subtext">Nilgiris Horticulture Organic Farmers Association</div>
          <h2 class="banner-inv-title">Invoice : INV-2026-001245</h2>
        </div>

        <!-- 2-Column Main Layout -->
        <div class="invoice-two-col-layout">
          <!-- Left Column -->
          <div class="invoice-left-col">
            <!-- Invoice Information Card -->
            <div class="tohfa-card">
              <h3 class="card-section-heading">Invoice Information</h3>
              <div class="invoice-info-grid">
                <div class="inv-field">
                  <span class="inv-k">Invoice Number</span>
                  <span class="inv-v font-bold">INV-2026-001245</span>
                </div>
                <div class="inv-field">
                  <span class="inv-k">Order Number</span>
                  <span class="inv-v font-bold">ORD-002154</span>
                </div>
                <div class="inv-field">
                  <span class="inv-k">Date</span>
                  <span class="inv-v font-bold">25 Sep 2026</span>
                </div>
                <div class="inv-field">
                  <span class="inv-k">Sales Channel</span>
                  <span class="inv-v font-bold">Direct Sale</span>
                </div>
                <div class="inv-field">
                  <span class="inv-k">Warehouse</span>
                  <span class="inv-v font-bold">Coonoor Warehouse</span>
                </div>
              </div>
            </div>

            <!-- Bill To Card -->
            <div class="tohfa-card" style="margin-top: 18px;">
              <h3 class="card-section-heading">Bill To</h3>
              <div class="customer-avatar-row">
                <div class="customer-avatar-circle">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                  </svg>
                </div>
                <div class="customer-avatar-meta">
                  <span class="c-name font-bold" style="font-size: 16px;">Ravi Kumar</span>
                  <span class="c-id">Customer ID: CUS-001245 • Mobile: +91 XXXXX XXXXX</span>
                </div>
              </div>
            </div>

            <!-- Product / Line Items Card -->
            <div class="tohfa-card" style="margin-top: 18px;">
              <h3 class="card-section-heading">Product / Line Items</h3>
              <div class="confirm-table-wrap">
                <table class="confirm-table">
                  <thead>
                    <tr>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>QUANTITY</th>
                      <th>UNIT PRICE</th>
                      <th style="text-align: right;">AMOUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <div class="prod-thumb-name">
                          <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                          <span class="font-bold">Tomato</span>
                        </div>
                      </td>
                      <td><span class="badge-grade1-green">Grade 1</span></td>
                      <td class="font-bold">5 KG</td>
                      <td class="font-bold">₹100</td>
                      <td class="font-bold text-right">₹500</td>
                    </tr>
                    <tr>
                      <td>
                        <div class="prod-thumb-name">
                          <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                          <span class="font-bold">Carrot</span>
                        </div>
                      </td>
                      <td><span class="badge-grade1-green">Grade 1</span></td>
                      <td class="font-bold">3 KG</td>
                      <td class="font-bold">₹80</td>
                      <td class="font-bold text-right">₹240</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <!-- Right Column -->
          <div class="invoice-right-col">
            <!-- Amount Summary Card -->
            <div class="tohfa-card">
              <h3 class="card-section-heading">Amount Summary</h3>
              <div class="summary-breakdown-list">
                <div class="sb-item">
                  <span class="sb-k">Subtotal</span>
                  <span class="sb-v font-bold">₹740</span>
                </div>
                <div class="sb-item">
                  <span class="sb-k">Discount</span>
                  <span class="sb-v font-bold">₹0</span>
                </div>
                <div class="sb-item">
                  <span class="sb-k">GST</span>
                  <span class="sb-v font-bold">₹0</span>
                </div>
                <div class="total-highlight-banner" style="margin-top: 14px;">
                  <span class="tot-lbl">Total</span>
                  <span class="tot-val">₹740</span>
                </div>
              </div>
            </div>

            <!-- Payment Information Card -->
            <div class="tohfa-card" style="margin-top: 18px;">
              <h3 class="card-section-heading">Payment Information</h3>
              <div class="payment-info-flex">
                <div>
                  <span class="inv-k">Payment Status</span>
                  <div style="margin-top: 4px;">
                    <span class="badge-paid-pill">✔ Paid</span>
                  </div>
                </div>
                <div>
                  <span class="inv-k">Payment Method</span>
                  <div class="font-bold" style="margin-top: 4px; font-size: 15px;">Wallet</div>
                </div>
              </div>
            </div>

            <!-- Invoice Timeline Card -->
            <div class="tohfa-card" style="margin-top: 18px;">
              <h3 class="card-section-heading">Invoice Timeline</h3>
              <div class="vertical-timeline">
                <div class="vt-item vt-item-center">
                  <div class="vt-dot-green"></div>
                  <div class="vt-content">
                    <span class="vt-title font-bold">Invoice Generated</span>
                    <span class="vt-date">25 Sep 2026, 10:42 AM</span>
                  </div>
                </div>
                <div class="vt-item vt-item-center">
                  <div class="vt-dot-green"></div>
                  <div class="vt-content">
                    <span class="vt-title font-bold">Invoice Linked to Order</span>
                    <span class="vt-date">25 Sep 2026, 10:42 AM</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Generated By Card -->
            <div class="tohfa-card" style="margin-top: 18px;">
              <div class="customer-avatar-row">
                <div class="customer-avatar-circle" style="background: #FDF0E2; color: #8A4E15;">
                  <span class="material-symbols-outlined" aria-hidden="true">person</span>
                </div>
                <div class="customer-avatar-meta">
                  <span class="inv-k">Generated By</span>
                  <span class="font-bold" style="font-size: 15px; color: #1D2420;">SWA - Suresh</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 9: SALE DETAILS (IMAGE 3: media_1796015997862_f8defc29.jpg)  -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'sale_detail'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header" style="justify-content: space-between;">
          <div class="header-left" style="display: flex; align-items: center; gap: 14px;">
            <div class="header-icon-badge" style="background: #FDF0E2; color: #E48932;">
              🛒
            </div>
            <div>
              <div style="display: flex; align-items: center; gap: 10px;">
                <h1 class="page-title" style="margin: 0; font-size: 22px;">Sale Details</h1>
                <span class="badge-completed-green">Completed</span>
              </div>
              <p class="page-subtitle" style="margin: 2px 0 0 0;">
                View complete sale information, payment, invoice and timeline.
              </p>
            </div>
          </div>
          <div class="header-right-actions">
            <button class="btn-outline-action" type="button" (click)="navigateTo('orders')">
              ← Back to Sales
            </button>
          </div>
        </header>

        <!-- Top Row 2-Card Grid -->
        <div class="sale-details-top-grid">
          <!-- Sale Information -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Sale Information</h3>
            <div class="sale-info-grid-4">
              <div class="ci-item">
                <span class="ci-lbl">Sale ID</span>
                <span class="ci-val font-bold">SALE-00251</span>
              </div>
              <div class="ci-item">
                <span class="ci-lbl">Created</span>
                <span class="ci-val font-bold">24 Sep, 6:35 PM</span>
              </div>
              <div class="ci-item">
                <span class="ci-lbl">Warehouse</span>
                <span class="ci-val font-bold">Coonoor</span>
              </div>
              <div class="ci-item">
                <span class="ci-lbl">Channel</span>
                <span class="ci-val font-bold">Direct Sale</span>
              </div>
            </div>
          </div>

          <!-- Customer -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Customer</h3>
            <div class="customer-card-three-items">
              <div class="customer-avatar-circle">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                  <circle cx="12" cy="7" r="4"></circle>
                </svg>
              </div>
              <div class="ci-item">
                <span class="ci-lbl">Customer</span>
                <span class="ci-val font-bold">Rajesh Kumar</span>
              </div>
              <div class="ci-item">
                <span class="ci-lbl">Customer ID</span>
                <span class="ci-val font-bold">CUS-00291</span>
              </div>
              <div class="ci-item">
                <span class="ci-lbl">Mobile</span>
                <span class="ci-val font-bold">+91 XXXXX XXXXX</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Items Table Card -->
        <div class="tohfa-card" style="margin-top: 18px;">
          <h3 class="card-section-heading">Items</h3>
          <div class="confirm-table-wrap">
            <table class="confirm-table">
              <thead>
                <tr>
                  <th>PRODUCT</th>
                  <th>GRADE</th>
                  <th>QUANTITY & UNIT PRICE</th>
                  <th>BATCH</th>
                  <th style="text-align: right;">LINE TOTAL</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <div class="prod-thumb-name">
                      <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                      <span class="font-bold">Tomato</span>
                    </div>
                  </td>
                  <td><span class="badge-grade1-green">Grade 1</span></td>
                  <td class="font-bold">2 KG &#64; ₹100</td>
                  <td class="font-bold" style="color: #5C6B63;">BTH-00231</td>
                  <td class="font-bold text-right">₹200</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- 3-Column Middle Grid -->
        <div class="sale-three-cards-grid" style="margin-top: 18px;">
          <!-- Amount Breakdown -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Amount Breakdown</h3>
            <div class="summary-breakdown-list">
              <div class="sb-item">
                <span class="sb-k">Subtotal</span>
                <span class="sb-v font-bold">₹320</span>
              </div>
              <div class="sb-item">
                <span class="sb-k">Discount</span>
                <span class="sb-v font-bold">₹0</span>
              </div>
              <div class="sb-item">
                <span class="sb-k">GST</span>
                <span class="sb-v font-bold">₹0</span>
              </div>
              <div class="total-highlight-banner" style="margin-top: 12px;">
                <span class="tot-lbl">Total</span>
                <span class="tot-val">₹320</span>
              </div>
            </div>
          </div>

          <!-- Payment -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Payment</h3>
            <div class="summary-breakdown-list">
              <div class="sb-item">
                <span class="sb-k">Payment Method</span>
                <span class="sb-v font-bold">UPI</span>
              </div>
              <div class="sb-item">
                <span class="sb-k">Payment Status</span>
                <span class="badge-paid-pill">Paid</span>
              </div>
              <div class="sb-item">
                <span class="sb-k">Transaction ID</span>
                <span class="sb-v font-bold" style="color: #5C6B63;">TXN-XXXXXX</span>
              </div>
            </div>
          </div>

          <!-- Invoice -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Invoice</h3>
            <div class="ci-item" style="margin-bottom: 16px;">
              <span class="ci-lbl">Invoice No.</span>
              <span class="ci-val font-bold" style="font-size: 15px;">INV-00251</span>
            </div>
            <button class="btn-outline-full-card" type="button" (click)="navigateTo('invoice_detail')">
              📄 View Invoice
            </button>
          </div>
        </div>

        <!-- Sale Timeline Card -->
        <div class="tohfa-card" style="margin-top: 18px;">
          <h3 class="card-section-heading">Sale Timeline</h3>
          <div class="horizontal-stepper-timeline">
            <div class="hst-node">
              <div class="hst-circle-green">✔</div>
              <span class="hst-step-title font-bold">Sale Created</span>
              <span class="hst-step-time">6:30 PM</span>
            </div>
            <div class="hst-line-green"></div>
            <div class="hst-node">
              <div class="hst-circle-green">✔</div>
              <span class="hst-step-title font-bold">Products Added</span>
              <span class="hst-step-time">6:31 PM</span>
            </div>
            <div class="hst-line-green"></div>
            <div class="hst-node">
              <div class="hst-circle-green">✔</div>
              <span class="hst-step-title font-bold">Stock Checked</span>
              <span class="hst-step-time">6:32 PM</span>
            </div>
            <div class="hst-line-green"></div>
            <div class="hst-node">
              <div class="hst-circle-green">✔</div>
              <span class="hst-step-title font-bold">Payment Initiated</span>
              <span class="hst-step-time">6:34 PM</span>
            </div>
            <div class="hst-line-green"></div>
            <div class="hst-node">
              <div class="hst-circle-green">✔</div>
              <span class="hst-step-title font-bold">Payment Confirmed</span>
              <span class="hst-step-time">6:35 PM</span>
            </div>
            <div class="hst-line-green"></div>
            <div class="hst-node">
              <div class="hst-circle-green">✔</div>
              <span class="hst-step-title font-bold">Sale Completed</span>
              <span class="hst-step-time">6:35 PM</span>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 10: PURCHASE ORDER DETAILS (IMAGE 4: media_1796016014326_7fd648c8.jpg) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'po_detail'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header" style="justify-content: space-between;">
          <div class="header-left" style="display: flex; align-items: center; gap: 14px;">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">description</span>
            </div>
            <div>
              <h1 class="page-title" style="margin: 0; font-size: 22px;">Purchase Order Details PO-0009</h1>
              <p class="page-subtitle" style="margin: 2px 0 0 0;">
                View purchase order information and activity.
              </p>
            </div>
          </div>
          <div class="header-right-actions">
            <span class="badge-closed-gray">Closed</span>
            <button class="btn-outline-action" type="button" (click)="navigateTo('orders')">
              ← Back to Purchase Orders
            </button>
          </div>
        </header>

        <!-- Two Columns Layout -->
        <div class="po-details-two-col-grid">
          <!-- Left Column (PO Details Card) -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Purchase Order PO-0009</h3>
            <div class="po-spec-rows-list">
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">description</span></div>
                <span class="spec-label">PO Number</span>
                <span class="spec-value font-bold">PO-0009</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">list_alt</span></div>
                <span class="spec-label">Source Listing</span>
                <span class="spec-value font-bold">LST-2909</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">person</span></div>
                <span class="spec-label">Farmer</span>
                <span class="spec-value font-bold">Kumar (FMR-00098)</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">eco</span></div>
                <span class="spec-label">Product, Grade</span>
                <span class="spec-value font-bold">Beans · Grade 2</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">inventory_2</span></div>
                <span class="spec-label">Ordered Quantity</span>
                <span class="spec-value font-bold">60 kg</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">sell</span></div>
                <span class="spec-label">Original Listing Price</span>
                <span class="spec-value font-bold">₹55.00/kg</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">handshake</span></div>
                <span class="spec-label">Accepted Counter-offer</span>
                <span class="spec-value font-bold" style="color: #7A8981;">None</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">payments</span></div>
                <span class="spec-label">Final Agreed Terms</span>
                <span class="spec-value font-bold">₹55.00/kg · Total ₹3,300.00</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">warehouse</span></div>
                <span class="spec-label">Warehouse</span>
                <span class="spec-value font-bold">Main Warehouse, Ooty</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span></div>
                <span class="spec-label">Created</span>
                <span class="spec-value font-bold">30 Sep 2026</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">list_alt</span></div>
                <span class="spec-label">Receipt Status</span>
                <span class="spec-value font-bold">Completed</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">lock</span></div>
                <span class="spec-label">PO Status</span>
                <span class="spec-value font-bold">Closed</span>
              </div>
            </div>
          </div>

          <!-- Right Column -->
          <div class="po-right-sidebar">
            <div class="tohfa-card">
              <h3 class="card-section-heading">Activity</h3>
              <div class="activity-green-card">
                <div class="act-meta">
                  <span class="act-dot-green">●</span>
                  <span class="act-time">30 Sep 2026, 09:00 • System</span>
                </div>
                <div class="act-desc font-bold">
                  Purchase order generated: From listing LST-2909
                </div>
              </div>
            </div>

            <!-- Action buttons card -->
            <div class="po-action-buttons-row" style="margin-top: 18px;">
              <button class="btn-confirm-orange" type="button" style="flex: 1; padding: 12px 18px; font-size: 14px;" (click)="navigateTo('gr_detail')">
                <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">inventory_2</span> Open Goods Receipt
              </button>
              <button class="btn-outline-action" type="button" style="padding: 12px 18px;" (click)="showToast('PO Closed')">
                <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">cancel</span> Close
              </button>
            </div>
          </div>
        </div>

        <div class="screen-footer-tag">
          SA-M8-S07 • Purchase Order Details
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 11: GOODS RECEIPT DETAILS (IMAGE 5: media_1796016032324_6eb915c9.jpg) -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'gr_detail'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header" style="justify-content: space-between;">
          <div class="header-left" style="display: flex; align-items: center; gap: 14px;">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">inventory_2</span>
            </div>
            <div>
              <div style="display: flex; align-items: center; gap: 10px;">
                <h1 class="page-title" style="margin: 0; font-size: 22px;">Goods Receipt Details — GR-0008</h1>
                <span class="badge-accepted-green">Accepted</span>
              </div>
              <p class="page-subtitle" style="margin: 2px 0 0 0;">
                View purchase order, receipt, quality assessment and decision.
              </p>
            </div>
          </div>
          <div class="header-right-actions">
            <button class="btn-outline-action" type="button" (click)="navigateTo('po_detail')">
              ← Back to Goods Receipts
            </button>
          </div>
        </header>

        <!-- Top 3-Column Grid -->
        <div class="gr-top-three-grid">
          <!-- Card 1: Purchase Order Summary -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Purchase Order Summary</h3>
            <div class="po-spec-rows-list">
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">description</span></div>
                <span class="spec-label">PO Number</span>
                <span class="spec-value font-bold">PO-0009</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">list_alt</span></div>
                <span class="spec-label">Source Listing</span>
                <span class="spec-value font-bold">LST-2909</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">person</span></div>
                <span class="spec-label">Farmer</span>
                <span class="spec-value font-bold">Kumar (FMR-00098)</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">eco</span></div>
                <span class="spec-label">Product, Grade</span>
                <span class="spec-value font-bold">Beans · Grade 2</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">inventory_2</span></div>
                <span class="spec-label">Ordered Quantity</span>
                <span class="spec-value font-bold">60 kg</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">sell</span></div>
                <span class="spec-label">Agreed Unit Price</span>
                <span class="spec-value font-bold">₹55.00/kg</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">payments</span></div>
                <span class="spec-label">Total Amount</span>
                <span class="spec-value font-bold">₹3,300.00</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">warehouse</span></div>
                <span class="spec-label">Warehouse</span>
                <span class="spec-value font-bold">Main Warehouse, Ooty</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">lock</span></div>
                <span class="spec-label">Purchase Status</span>
                <span class="spec-value font-bold">Closed</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">handshake</span></div>
                <span class="spec-label">Listing Negotiation</span>
                <span class="spec-value font-bold" style="color: #7A8981;">No counter-offer</span>
              </div>
            </div>
          </div>

          <!-- Card 2: Goods Receipt Details -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Goods Receipt Details</h3>
            <div class="po-spec-rows-list">
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">description</span></div>
                <span class="spec-label">Goods Receipt (GR) No.</span>
                <span class="spec-value font-bold">GR-0008</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span></div>
                <span class="spec-label">Received Date & Time</span>
                <span class="spec-value font-bold">2 Oct 2026, 11:00</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">link</span></div>
                <span class="spec-label">Related PO</span>
                <span class="spec-value font-bold">PO-0009</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">warehouse</span></div>
                <span class="spec-label">Warehouse</span>
                <span class="spec-value font-bold">Main Warehouse, Ooty</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">scale</span></div>
                <span class="spec-label">Gross Quantity</span>
                <span class="spec-value font-bold">60 kg</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">notes</span></div>
                <span class="spec-label">Receipt Notes</span>
                <span class="spec-value font-bold" style="color: #7A8981;">—</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">image</span></div>
                <span class="spec-label">Receipt Photos</span>
                <span class="photo-file-chip"><span class="material-symbols-outlined" aria-hidden="true">image</span> receipt-GR-0008.jpg</span>
              </div>
              <div class="po-spec-row">
                <div class="spec-icon-box"><span class="material-symbols-outlined" aria-hidden="true">person</span></div>
                <span class="spec-label">Recorded By</span>
                <span class="spec-value font-bold">Ooty Warehouse Admin</span>
              </div>
            </div>
          </div>

          <!-- Card 3: Quality Check -->
          <div class="tohfa-card">
            <h3 class="card-section-heading">Quality Check</h3>
            <div class="qc-checklist">
              <div class="qc-row">
                <div class="qc-icon-title">
                  <span class="material-symbols-outlined qc-glyph" aria-hidden="true">visibility</span>
                  <div>
                    <span class="qc-name font-bold">Appearance</span>
                    <span class="qc-sub">Notes: — Evidence: —</span>
                  </div>
                </div>
                <span class="badge-pass-green">Pass</span>
              </div>
              <div class="qc-row">
                <div class="qc-icon-title">
                  <span class="material-symbols-outlined qc-glyph" aria-hidden="true">straighten</span>
                  <div>
                    <span class="qc-name font-bold">Size Uniformity</span>
                    <span class="qc-sub">Notes: — Evidence: —</span>
                  </div>
                </div>
                <span class="badge-pass-green">Pass</span>
              </div>
              <div class="qc-row">
                <div class="qc-icon-title">
                  <span class="material-symbols-outlined qc-glyph" aria-hidden="true">water_drop</span>
                  <div>
                    <span class="qc-name font-bold">Moisture</span>
                    <span class="qc-sub">Notes: — Evidence: —</span>
                  </div>
                </div>
                <span class="badge-pass-green">Pass</span>
              </div>
              <div class="qc-row">
                <div class="qc-icon-title">
                  <span class="material-symbols-outlined qc-glyph" aria-hidden="true">shield</span>
                  <div>
                    <span class="qc-name font-bold">Damage / Pest</span>
                    <span class="qc-sub">Notes: — Evidence: —</span>
                  </div>
                </div>
                <span class="badge-pass-green">Pass</span>
              </div>
              <div class="qc-row">
                <div class="qc-icon-title">
                  <span class="material-symbols-outlined qc-glyph" aria-hidden="true">spa</span>
                  <div>
                    <span class="qc-name font-bold">Freshness</span>
                    <span class="qc-sub">Notes: — Evidence: —</span>
                  </div>
                </div>
                <span class="badge-pass-green">Pass</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Middle Card: Decision Summary -->
        <div class="tohfa-card" style="margin-top: 18px;">
          <h3 class="card-section-heading">Decision Summary</h3>
          <div class="decision-kpi-boxes-grid">
            <div class="decision-kpi-box box-accepted">
              <span class="d-kpi-lbl">Decision</span>
              <span class="d-kpi-val font-bold">✔ Accepted</span>
            </div>
            <div class="decision-kpi-box">
              <span class="d-kpi-lbl">Gross Quantity</span>
              <span class="d-kpi-val font-bold">60 kg</span>
            </div>
            <div class="decision-kpi-box">
              <span class="d-kpi-lbl">Accepted Quantity</span>
              <span class="d-kpi-val font-bold">60 kg</span>
            </div>
            <div class="decision-kpi-box">
              <span class="d-kpi-lbl">Rejected Quantity</span>
              <span class="d-kpi-val font-bold">0 kg</span>
            </div>
            <div class="decision-kpi-box">
              <span class="d-kpi-lbl">Unaccounted</span>
              <span class="d-kpi-val font-bold">0 kg</span>
            </div>
          </div>

          <div class="decision-meta-row" style="margin-top: 16px;">
            <div class="ci-item">
              <span class="ci-lbl">Decision Notes</span>
              <span class="ci-val font-bold">—</span>
            </div>
            <div class="ci-item">
              <span class="ci-lbl">Decision By</span>
              <span class="ci-val font-bold inline-ico-val"><span class="material-symbols-outlined" aria-hidden="true">person</span> Demo Warehouse Admin</span>
            </div>
            <div class="ci-item">
              <span class="ci-lbl">Decision Date</span>
              <span class="ci-val font-bold inline-ico-val"><span class="material-symbols-outlined" aria-hidden="true">calendar_today</span> 2 Oct 2026, 14:00</span>
            </div>
          </div>

          <div class="queued-inventory-banner" style="margin-top: 16px;">
            <span>✔ Queued for Inventory & Warehouse (HO-0005).</span>
          </div>
        </div>

        <!-- Bottom Card: Quality Counter-Offer -->
        <div class="tohfa-card" style="margin-top: 18px;">
          <h3 class="card-section-heading">Quality Counter-Offer</h3>
          <div class="counter-offer-content-row">
            <div class="co-info-pair">
              <div class="co-subbox">
                <span class="ci-lbl">Listing Negotiation</span>
                <span class="font-bold" style="color: #1D2420;">No counter-offer</span>
              </div>
              <div class="co-subbox">
                <span class="ci-lbl">Goods Receipt</span>
                <span class="font-bold" style="color: #1D2420;">GR-0008 • PO PO-0009</span>
              </div>
            </div>
            <button class="btn-confirm-orange" type="button" style="padding: 12px 24px; font-size: 14px;" (click)="showToast('Payout intimated for Kumar (PO-0009) — ₹3,300.00')">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">payments</span> Intimate Payout
            </button>
          </div>
        </div>

        <div class="screen-footer-tag">
          SA-M8-S07 • Purchase Order Details / Goods Receipt
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 12: CUSTOMER ORDER DETAIL (ORD-1024 EXACT UI)                  -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'order_detail'" class="view-content fade-in">
        <!-- TOP PAGE HEADER -->
        <header class="page-top-header" style="margin-bottom: 18px;">
          <div class="header-left" style="display: flex; align-items: center; gap: 12px;">
            <button
              class="btn-back-circle"
              type="button"
              (click)="goBackFromOrderDetail()"
              title="Back to Orders"
              aria-label="Back to Orders"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="page-icon-badge" style="width: 38px; height: 38px;">
              <span class="material-symbols-outlined" aria-hidden="true">receipt_long</span>
            </div>
            <h1 class="page-title" style="margin: 0; font-size: 22px; font-weight: 800;">{{ activeOrderDetail().id }}</h1>
          </div>
        </header>

        <!-- TWO COLUMNS LAYOUT -->
        <div class="ord-detail-two-col-grid">
          <!-- LEFT / MAIN COLUMN -->
          <div class="order-detail-left-col">
            <!-- Order Summary Card (White card with Peach Banner Bar inside) -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <h3 class="ord-card-heading" style="margin-bottom: 12px;">Order Summary</h3>
              <div class="ord-summary-peach-bar">
                <div class="ci-item">
                  <span class="ci-lbl">Order ID</span>
                  <span class="ci-val font-bold" style="font-size: 14px;">{{ activeOrderDetail().id }}</span>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">Order Date</span>
                  <span class="ci-val font-bold">{{ activeOrderDetail().orderDate }}</span>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">Status</span>
                  <div>
                    <span [class]="orderCancelled() ? 'badge-cancelled-red' : 'badge-confirmed-green'">
                      {{ orderCancelled() ? 'Cancelled' : activeOrderDetail().status }}
                    </span>
                  </div>
                </div>
                <div class="ci-item">
                  <span class="ci-lbl">Warehouse</span>
                  <span class="ci-val font-bold">{{ orderWarehouseLabel() }}</span>
                </div>
              </div>
            </div>

            <!-- Customer & Fulfilment 2-Card Row -->
            <div class="confirm-two-cards-grid">
              <div class="tohfa-card" style="padding: 16px 20px;">
                <h3 class="ord-card-heading" style="margin-bottom: 12px;">Customer</h3>
                <div class="ord-split-info-row">
                  <div class="ord-split-left">
                    <div class="ord-icon-square">
                      <span class="material-symbols-outlined" aria-hidden="true">person</span>
                    </div>
                    <span class="font-bold" style="font-size: 14px; color: #1D2420;">{{ activeOrderDetail().customer }}</span>
                  </div>
                  <div class="ord-split-right">
                    <span class="ci-lbl">Phone</span>
                    <span class="ci-val font-bold">+91 XXXXX XXXXX</span>
                  </div>
                </div>
              </div>

              <div class="tohfa-card" style="padding: 16px 20px;">
                <h3 class="ord-card-heading" style="margin-bottom: 12px;">Fulfilment</h3>
                <div class="ord-split-info-row">
                  <div class="ord-split-left">
                    <div class="ord-icon-square">
                      <span class="material-symbols-outlined" aria-hidden="true">local_shipping</span>
                    </div>
                    <span class="font-bold" style="font-size: 13.5px; color: #1D2420;">{{ activeOrderDetail().fulfilment }}</span>
                  </div>
                  <div class="ord-split-right">
                    <span class="ci-lbl">Pickup Warehouse</span>
                    <span class="ci-val font-bold">{{ orderWarehouseLabel() }} Warehouse</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Order Items Card -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <h3 class="ord-card-heading" style="margin-bottom: 12px;">Order Items</h3>
              <div class="confirm-table-wrap">
                <table class="confirm-table ord-items-table">
                  <thead>
                    <tr>
                      <th>PRODUCT</th>
                      <th>GRADE</th>
                      <th>QUANTITY</th>
                      <th>UNIT PRICE</th>
                      <th style="text-align: right;">AMOUNT (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr *ngFor="let item of activeOrderDetail().items">
                      <td>
                        <div class="prod-thumb-name">
                          <span class="prod-thumb-dashed"><span class="material-symbols-outlined" aria-hidden="true">eco</span></span>
                          <span class="font-bold">{{ item.product }}</span>
                        </div>
                      </td>
                      <td>{{ item.grade }}</td>
                      <td class="font-bold">{{ item.qty }}</td>
                      <td class="font-bold">₹{{ item.unitPrice }}</td>
                      <td class="font-bold text-right">₹{{ item.amount }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- INITIAL STATE (SA-M8-S09): Amount + Pickup Info (2-col) -> Payment -> Assign Button -->
            <ng-container *ngIf="!showOrderAssignment(); else assignedGridLayout">
              <div class="confirm-two-cards-grid" style="margin-top: 0;">
                <!-- Amount -->
                <div class="tohfa-card" style="padding: 16px 18px;">
                  <h3 class="ord-card-heading" style="margin-bottom: 14px;">Amount</h3>
                  <div class="summary-breakdown-list">
                    <div class="sb-item">
                      <span class="sb-k">Subtotal</span>
                      <span class="sb-v font-bold">₹{{ activeOrderDetail().subtotal }}</span>
                    </div>
                    <div class="sb-item">
                      <span class="sb-k">Discount</span>
                      <span class="sb-v font-bold">₹0</span>
                    </div>
                    <div class="sb-item">
                      <span class="sb-k">GST</span>
                      <span class="sb-v font-bold">₹{{ activeOrderDetail().gst }}</span>
                    </div>
                    <div class="sb-item">
                      <span class="sb-k">Delivery Fee</span>
                      <span class="sb-v font-bold">₹0</span>
                    </div>
                    <div class="sb-item ord-amount-total-row">
                      <span class="font-bold" style="color: #1D2420;">Total</span>
                      <span class="font-bold" style="color: #E48932; font-size: 16px;">₹{{ activeOrderDetail().total }}</span>
                    </div>
                  </div>
                </div>

                <!-- Pickup Information -->
                <div class="tohfa-card" style="padding: 16px 18px;">
                  <h3 class="ord-card-heading" style="margin-bottom: 14px;">Pickup Information</h3>
                  <div class="ord-kv-rows">
                    <div class="ord-kv-row">
                      <span class="ci-lbl">Pickup Status</span>
                      <span class="badge-pending-amber">Pending</span>
                    </div>
                    <div class="ord-kv-row">
                      <span class="ci-lbl">Pickup OTP</span>
                      <span class="ci-val font-bold">Verification required</span>
                    </div>
                    <div class="ord-kv-row">
                      <span class="ci-lbl">Order Pickup Type</span>
                      <span class="ci-val font-bold">Direct Pickup</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Full-Width Payment Card -->
              <div class="tohfa-card" style="padding: 16px 20px;">
                <h3 class="ord-card-heading" style="margin-bottom: 12px;">Payment</h3>
                <div class="payment-info-flex">
                  <div>
                    <span class="ci-lbl">Payment Status</span>
                    <div style="margin-top: 6px;"><span class="badge-paid-pill">Paid</span></div>
                  </div>
                  <div style="text-align: right;">
                    <span class="ci-lbl">Payment Method</span>
                    <div class="ci-val font-bold" style="margin-top: 6px; font-size: 14px;">Wallet</div>
                  </div>
                </div>
              </div>

              <!-- Assign to warehouse Trigger Button -->
              <button class="btn-assign-warehouse-outline" type="button" (click)="showOrderAssignment.set(true)">
                <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">storefront</span>
                <span>Assign to warehouse</span>
              </button>
            </ng-container>

            <!-- ASSIGNMENT STATE (SA-M8-S09a): 3-col (Amount | Payment | Pickup Info) -> Order Assignment -->
            <ng-template #assignedGridLayout>
              <div class="sale-three-cards-grid" style="gap: 16px;">
                <!-- Amount -->
                <div class="tohfa-card" style="padding: 16px 18px;">
                  <h3 class="ord-card-heading" style="margin-bottom: 14px;">Amount</h3>
                  <div class="summary-breakdown-list">
                    <div class="sb-item">
                      <span class="sb-k">Subtotal</span>
                      <span class="sb-v font-bold">₹{{ activeOrderDetail().subtotal }}</span>
                    </div>
                    <div class="sb-item">
                      <span class="sb-k">Discount</span>
                      <span class="sb-v font-bold">₹0</span>
                    </div>
                    <div class="sb-item">
                      <span class="sb-k">GST</span>
                      <span class="sb-v font-bold">₹{{ activeOrderDetail().gst }}</span>
                    </div>
                    <div class="sb-item">
                      <span class="sb-k">Delivery Fee</span>
                      <span class="sb-v font-bold">₹0</span>
                    </div>
                    <div class="sb-item ord-amount-total-row">
                      <span class="font-bold" style="color: #1D2420;">Total</span>
                      <span class="font-bold" style="color: #E48932; font-size: 16px;">₹{{ activeOrderDetail().total }}</span>
                    </div>
                  </div>
                </div>

                <!-- Payment -->
                <div class="tohfa-card" style="padding: 16px 18px;">
                  <h3 class="ord-card-heading" style="margin-bottom: 14px;">Payment</h3>
                  <div class="summary-breakdown-list">
                    <div class="ci-item">
                      <span class="ci-lbl">Payment Status</span>
                      <div style="margin-top: 4px;"><span class="badge-paid-pill">Paid</span></div>
                    </div>
                    <div class="ci-item" style="margin-top: 10px;">
                      <span class="ci-lbl">Payment Method</span>
                      <span class="ci-val font-bold" style="margin-top: 2px; font-size: 13.5px;">Wallet</span>
                    </div>
                  </div>
                </div>

                <!-- Pickup Information -->
                <div class="tohfa-card" style="padding: 16px 18px;">
                  <h3 class="ord-card-heading" style="margin-bottom: 14px;">Pickup Information</h3>
                  <div class="ord-kv-rows">
                    <div class="ord-kv-row">
                      <span class="ci-lbl">Pickup Status</span>
                      <span class="badge-pending-amber">Pending</span>
                    </div>
                    <div class="ord-kv-row">
                      <span class="ci-lbl">Pickup OTP</span>
                      <span class="ci-val font-bold">Required</span>
                    </div>
                    <div class="ord-kv-row">
                      <span class="ci-lbl">Pickup Type</span>
                      <span class="ci-val font-bold">Direct</span>
                    </div>
                  </div>
                </div>
              </div>

              <!-- Order Assignment Card -->
              <div class="tohfa-card" style="padding: 18px 20px;">
                <h3 class="ord-card-heading" style="margin-bottom: 6px;">Order Assignment</h3>
                <label class="ci-lbl" style="display: block; margin-bottom: 8px;">Assign to Warehouse</label>
                <div class="order-assignment-flex-row">
                  <div class="ord-assign-select-wrap">
                    <select class="custom-assignment-select" [(ngModel)]="assignedWarehouse">
                      <option value="Ooty">Ooty</option>
                      <option value="Coonoor">Coonoor</option>
                      <option value="Kotagiri">Kotagiri</option>
                      <option value="Gudalur Market">Gudalur Market</option>
                    </select>
                    <span class="material-symbols-outlined ord-assign-chevron" aria-hidden="true">expand_more</span>
                  </div>
                  <button class="btn-confirm-orange" type="button" style="padding: 10px 22px; font-size: 13px;" (click)="assignOrderWarehouse()">
                    <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">storefront</span>
                    <span>Assign order</span>
                  </button>
                </div>
              </div>
            </ng-template>

            <!-- Notes Card -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <h3 class="ord-card-heading" style="margin-bottom: 8px;">Notes</h3>
              <p style="margin: 0; font-size: 13px; color: #5C6B63;">
                Please pack tomatoes separately if possible.
              </p>
            </div>

            <!-- Order Timeline Card -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px;">
                <h3 class="ord-card-heading" style="margin: 0;">Order Timeline</h3>
                <button class="text-link-orange" type="button" style="font-size: 12px;" (click)="showToast('Full timeline history loaded.')">
                  View full timeline
                </button>
              </div>
              <div class="vertical-timeline">
                <div class="vt-item vt-item-center">
                  <div class="vt-dot-green"></div>
                  <div class="vt-content">
                    <span class="vt-title font-bold">Order Placed</span>
                  </div>
                  <span class="vt-time-right">10:32 AM</span>
                </div>
                <div class="vt-item vt-item-center">
                  <div class="vt-dot-green"></div>
                  <div class="vt-content">
                    <span class="vt-title font-bold">Order Confirmed</span>
                  </div>
                  <span class="vt-time-right">10:34 AM</span>
                </div>
                <div class="vt-item vt-item-center">
                  <div [class]="orderStockChecked() ? 'vt-dot-green' : 'vt-dot-gray'"></div>
                  <div class="vt-content">
                    <span class="vt-title" [class.font-bold]="orderStockChecked()" [style.color]="orderStockChecked() ? '#1D2420' : '#9AA294'">Stock Checked</span>
                  </div>
                  <span class="vt-time-right" [style.color]="orderStockChecked() ? '#1D2420' : '#9AA294'">{{ orderStockChecked() ? 'Just now' : '—' }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- RIGHT SIDEBAR COLUMN -->
          <div class="order-detail-right-col">
            <!-- Pickup Information Card (Horizontal Rows matching Screenshot) -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <h3 class="ord-card-heading" style="margin-bottom: 14px;">Pickup Information</h3>
              <div class="ord-kv-rows">
                <div class="ord-kv-row">
                  <span class="ci-lbl">Pickup Status</span>
                  <span class="badge-pending-amber">Pending</span>
                </div>
                <div class="ord-kv-row">
                  <span class="ci-lbl">Pickup OTP</span>
                  <span class="ci-val font-bold">Verification required</span>
                </div>
                <div class="ord-kv-row">
                  <span class="ci-lbl">Order Pickup Type</span>
                  <span class="ci-val font-bold">Direct Pickup</span>
                </div>
              </div>
            </div>

            <!-- Order Summary Hero Card -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <h3 class="ord-card-heading" style="margin-bottom: 6px;">Order Summary</h3>
              <div class="ci-lbl" style="margin-bottom: 4px;">Total Amount</div>
              <div class="hero-total-amount" style="font-size: 26px; font-weight: 800; color: #E48932;">
                ₹{{ activeOrderDetail().total }}
              </div>
            </div>

            <!-- Quick Actions Card -->
            <div class="tohfa-card" style="padding: 18px 20px;">
              <h3 class="ord-card-heading" style="margin-bottom: 14px;">Quick Actions</h3>
              <div style="display: flex; flex-direction: column; gap: 10px;">
                <button class="btn-confirm-orange" type="button" style="width: 100%; padding: 11px 14px; font-size: 13px; font-weight: 700;" (click)="openCheckStockModal()">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">inventory_2</span>
                  <span>Check Stock</span>
                </button>
                <button class="btn-ord-report" type="button" (click)="openReportIssueModal()">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">warning</span>
                  <span>Report Issue</span>
                </button>
                <button class="btn-ord-cancel" type="button" [disabled]="orderCancelled()" (click)="openCancelOrderModal()">
                  <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">cancel</span>
                  <span>{{ orderCancelled() ? 'Order Cancelled' : 'Cancel Order' }}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL: ORDER QUICK ACTION - CHECK STOCK -->
      <!-- =================================================================== -->
      <div *ngIf="showCheckStockModal()" class="modal-backdrop fade-in" (click)="showCheckStockModal.set(false)">
        <div class="modal-card ord-qa-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">inventory_2</span>
              </div>
              <div>
                <h3 class="modal-title">Warehouse Stock Check</h3>
                <p class="modal-subtitle">{{ activeOrderDetail().id }} • {{ orderWarehouseLabel() }} Warehouse</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showCheckStockModal.set(false)" aria-label="Close modal">✕</button>
          </div>

          <div class="modal-body">
            <div class="ord-qa-summary-strip">
              <div>
                <span class="ci-lbl">Warehouse</span>
                <div class="ci-val font-bold">{{ orderWarehouseLabel() }} Warehouse</div>
              </div>
              <div>
                <span class="ci-lbl">Items Required</span>
                <div class="ci-val font-bold">{{ orderStockCheckRows().length }} items</div>
              </div>
              <div>
                <span class="ci-lbl">Availability</span>
                <div><span class="badge-confirmed-green">All In Stock</span></div>
              </div>
            </div>

            <div class="confirm-table-wrap" style="margin-top: 14px;">
              <table class="confirm-table ord-items-table">
                <thead>
                  <tr>
                    <th>PRODUCT</th>
                    <th>REQUIRED</th>
                    <th>AVAILABLE</th>
                    <th style="text-align: right;">STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let row of orderStockCheckRows()">
                    <td class="font-bold">{{ row.product }} ({{ row.grade }})</td>
                    <td class="font-bold">{{ row.required }}</td>
                    <td class="font-bold" style="color: #1e8e5a;">{{ row.available }}</td>
                    <td style="text-align: right;">
                      <span class="badge-confirmed-green">Available</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="modal-footer modal-footer-split">
            <button class="btn-confirm-orange modal-cta-expand" type="button" (click)="confirmStockChecked()">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">check_circle</span>
              <span>{{ orderStockChecked() ? 'Stock Already Checked' : 'Mark Stock Checked' }}</span>
            </button>
            <button class="btn-cancel" type="button" (click)="showCheckStockModal.set(false)">
              Close
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL: ORDER QUICK ACTION - REPORT ISSUE -->
      <!-- =================================================================== -->
      <div *ngIf="showReportIssueModal()" class="modal-backdrop fade-in" (click)="showReportIssueModal.set(false)">
        <div class="modal-card ord-qa-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip">
                <span class="material-symbols-outlined" aria-hidden="true">warning</span>
              </div>
              <div>
                <h3 class="modal-title">Report Order Issue</h3>
                <p class="modal-subtitle">{{ activeOrderDetail().id }} • {{ activeOrderDetail().customer }}</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showReportIssueModal.set(false)" aria-label="Close modal">✕</button>
          </div>

          <div class="modal-body">
            <div class="ord-qa-form-grid">
              <div class="field-block">
                <label class="pay-field-lbl" for="ord-issue-category">Issue Category <span class="req-star">*</span></label>
                <div class="ord-assign-select-wrap">
                  <select id="ord-issue-category" class="custom-assignment-select" [(ngModel)]="reportIssueCategory">
                    <option value="Stock Shortage">Stock Shortage</option>
                    <option value="Quality / Damage">Quality / Damage</option>
                    <option value="Pickup / Delivery Delay">Pickup / Delivery Delay</option>
                    <option value="Customer Unreachable">Customer Unreachable</option>
                    <option value="Billing Discrepancy">Billing Discrepancy</option>
                  </select>
                  <span class="material-symbols-outlined ord-assign-chevron" aria-hidden="true">expand_more</span>
                </div>
              </div>

              <div class="field-block">
                <label class="pay-field-lbl">Severity <span class="req-star">*</span></label>
                <div class="ord-severity-pills">
                  <button
                    *ngFor="let sev of ['Low', 'Medium', 'High']"
                    type="button"
                    class="ord-sev-btn"
                    [class.active]="reportIssueSeverity() === sev"
                    (click)="reportIssueSeverity.set(sev)"
                  >
                    {{ sev }}
                  </button>
                </div>
              </div>

              <div class="field-block">
                <label class="pay-field-lbl" for="ord-issue-notes">Issue Description <span class="req-star">*</span></label>
                <textarea
                  id="ord-issue-notes"
                  class="ord-qa-textarea"
                  rows="3"
                  placeholder="Describe the issue observed with this order..."
                  [(ngModel)]="reportIssueNotes"
                ></textarea>
              </div>
            </div>
          </div>

          <div class="modal-footer modal-footer-split">
            <button class="btn-confirm-orange modal-cta-expand" type="button" (click)="submitOrderIssue()">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">send</span>
              <span>Submit Issue</span>
            </button>
            <button class="btn-cancel" type="button" (click)="showReportIssueModal.set(false)">
              Cancel
            </button>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- MODAL: ORDER QUICK ACTION - CANCEL ORDER -->
      <!-- =================================================================== -->
      <div *ngIf="showCancelOrderModal()" class="modal-backdrop fade-in" (click)="showCancelOrderModal.set(false)">
        <div class="modal-card ord-qa-modal-card" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div class="modal-title-with-pill">
              <div class="modal-icon-chip modal-icon-chip-danger">
                <span class="material-symbols-outlined" aria-hidden="true">cancel</span>
              </div>
              <div>
                <h3 class="modal-title">Cancel Order</h3>
                <p class="modal-subtitle">{{ activeOrderDetail().id }} • {{ activeOrderDetail().customer }}</p>
              </div>
            </div>
            <button class="modal-close-btn" type="button" (click)="showCancelOrderModal.set(false)" aria-label="Close modal">✕</button>
          </div>

          <div class="modal-body">
            <div class="ord-cancel-warning-box">
              <span class="material-symbols-outlined" aria-hidden="true">error</span>
              <div>
                <strong>Confirm order cancellation</strong>
                <p>Cancelling {{ activeOrderDetail().id }} (₹{{ activeOrderDetail().total }}) will release reserved stock at {{ orderWarehouseLabel() }} Warehouse.</p>
              </div>
            </div>

            <div class="ord-qa-form-grid" style="margin-top: 14px;">
              <div class="field-block">
                <label class="pay-field-lbl" for="ord-cancel-reason">Cancellation Reason <span class="req-star">*</span></label>
                <div class="ord-assign-select-wrap">
                  <select id="ord-cancel-reason" class="custom-assignment-select" [(ngModel)]="cancelOrderReason">
                    <option value="Customer requested cancellation">Customer requested cancellation</option>
                    <option value="Insufficient warehouse stock">Insufficient warehouse stock</option>
                    <option value="Produce quality hold">Produce quality hold</option>
                    <option value="Duplicate order">Duplicate order</option>
                    <option value="Payment verification failed">Payment verification failed</option>
                  </select>
                  <span class="material-symbols-outlined ord-assign-chevron" aria-hidden="true">expand_more</span>
                </div>
              </div>

              <div class="field-block">
                <label class="pay-field-lbl" for="ord-cancel-notes">Additional Notes</label>
                <textarea
                  id="ord-cancel-notes"
                  class="ord-qa-textarea"
                  rows="2"
                  placeholder="Optional internal remarks for audit log..."
                  [(ngModel)]="cancelOrderNotes"
                ></textarea>
              </div>
            </div>
          </div>

          <div class="modal-footer modal-footer-split">
            <button class="btn-danger-solid modal-cta-expand" type="button" (click)="confirmCancelOrder()">
              <span class="material-symbols-outlined btn-mat-ico" aria-hidden="true">cancel</span>
              <span>Confirm Cancellation</span>
            </button>
            <button class="btn-cancel" type="button" (click)="showCancelOrderModal.set(false)">
              Keep Order
            </button>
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

      /* TOAST */
      .toast-popup {
        position: fixed;
        bottom: 24px;
        right: 28px;
        background: #1e8e5a;
        color: #ffffff;
        padding: 12px 20px;
        border-radius: 8px;
        font-size: 13px;
        font-weight: 500;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.15);
        display: flex;
        align-items: center;
        gap: 10px;
        z-index: 9999;
        cursor: pointer;
      }

      /* HEADER */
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

      .warehouse-select-box {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 8px 34px 8px 12px;
        font-size: 13px;
        box-shadow: 0 1px 2px rgba(29, 36, 32, 0.04);
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }

      .warehouse-select-box:hover {
        border-color: var(--tohfa-amber, #e48932);
      }

      .wh-home-icon {
        font-size: 17px;
        color: var(--tohfa-brown, #8a4e15);
      }

      .warehouse-select {
        appearance: none;
        -webkit-appearance: none;
        border: none;
        background: transparent;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        outline: none;
        padding-right: 4px;
      }

      .wh-chevron {
        position: absolute;
        right: 9px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .section-title {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 10px 0;
      }

      /* DASHBOARD KPI & QUICK ACTIONS GRIDS */
      .kpi-section {
        margin-bottom: 20px;
      }

      .kpi-cards-grid {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 14px;
      }

      .quick-actions-section {
        margin-bottom: 20px;
      }

      .quick-actions-grid {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 14px;
      }

      /* DASHBOARD 3-COLUMN BOTTOM GRID */
      .dashboard-three-col-grid {
        display: grid;
        grid-template-columns: 252px minmax(0, 1fr) 276px;
        gap: 16px;
        align-items: stretch;
      }

      .dash-summary-body {
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .summary-channel-item {
        display: flex;
        flex-direction: column;
        gap: 6px;
        cursor: pointer;
        padding: 6px 8px;
        margin: -6px -8px;
        border-radius: 8px;
        transition: background-color 0.15s ease;
      }

      .summary-channel-item:hover {
        background: #faf7f0;
      }

      .sch-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .sch-label-wrap {
        display: flex;
        align-items: center;
        gap: 7px;
      }

      .sch-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
      }

      .dot-amber { background: #e48932; }
      .dot-brown { background: #8a4e15; }
      .dot-info { background: #2c6fb0; }
      .dot-purple { background: #6b4fa0; }

      .sch-name {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .sch-meta {
        font-size: 11px;
        color: var(--tohfa-muted, #9aa294);
      }

      .sch-amt {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        font-variant-numeric: tabular-nums;
      }

      .sch-bar-track {
        height: 5px;
        border-radius: 999px;
        background: #f0eee4;
        overflow: hidden;
      }

      .sch-bar-fill {
        height: 100%;
        border-radius: 999px;
      }

      .fill-amber { background: #e48932; }
      .fill-brown { background: #8a4e15; }
      .fill-info { background: #2c6fb0; }
      .fill-purple { background: #6b4fa0; }

      .dash-summary-footer {
        margin-top: auto;
        padding: 14px 18px;
        background: #faf5ee;
        border-top: 1px solid #ebe5d8;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .dsf-left {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .dsf-lbl {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .dsf-sub {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .dsf-val {
        font-size: 18px;
        font-weight: 800;
        color: var(--tohfa-brown, #8a4e15);
        font-variant-numeric: tabular-nums;
      }

      .dash-orders-table thead th {
        padding: 10px 12px;
        background: #fcfaf5;
        border-bottom: 1px solid #ebe5d8;
      }

      .dash-orders-table tbody td {
        padding: 11px 12px;
      }

      .clickable-row {
        cursor: pointer;
        transition: background-color 0.14s ease;
      }

      .clickable-row:hover {
        background: #faf7f0;
      }

      .icon-action-btn {
        width: 30px;
        height: 30px;
        padding: 0;
        border-radius: 8px;
        background: var(--tohfa-amber-tint, #fbeede);
        border: 1px solid var(--tohfa-amber-border, #f6d9b3);
        color: var(--tohfa-brown, #8a4e15);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
      }

      .icon-action-btn .material-symbols-outlined {
        font-size: 16px;
      }

      .icon-action-btn:hover {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .attention-items-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .attention-item-row {
        background: #fcfaf5;
        border: 1px solid #ece7da;
        border-radius: 10px;
        padding: 11px 12px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .attention-item-row:hover {
        border-color: var(--tohfa-amber, #e48932);
        background: #fdf7ec;
      }

      .attention-item-left {
        display: flex;
        align-items: center;
        gap: 11px;
        min-width: 0;
      }

      .attention-item-icon {
        width: 34px;
        height: 34px;
        border-radius: 9px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .attention-item-icon .material-symbols-outlined {
        font-size: 18px;
      }

      .att-payment_pending {
        background: #fdf3dc;
        color: #c98a02;
      }

      .att-stock_issue {
        background: #fbeede;
        color: #8a4e15;
      }

      .att-failed_sale {
        background: #fdecec;
        color: #b3261e;
      }

      .att-invoice_issue {
        background: #e4edf5;
        color: #2c6fb0;
      }

      .attention-item-text {
        min-width: 0;
      }

      .item-title {
        font-size: 12.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.3;
      }

      .item-subtitle {
        font-size: 11px;
        color: var(--tohfa-slate, #5c6b63);
        line-height: 1.3;
      }

      .attention-chevron {
        font-size: 18px;
        color: var(--tohfa-muted, #9aa294);
        flex-shrink: 0;
      }

      .attention-item-row:hover .attention-chevron {
        color: var(--tohfa-amber, #e48932);
      }

      .att-detail-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .att-detail-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 12px;
        border-radius: 8px;
        background: #faf7f0;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        font-size: 13px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
      }

      .att-detail-bullet {
        font-size: 18px;
        color: #c98a02;
      }

      .prev-days-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .prev-day-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-radius: 10px;
        background: #faf7f0;
        border: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .pdr-date {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .pdr-meta {
        font-size: 11.5px;
        color: var(--tohfa-slate, #5c6b63);
        margin-top: 2px;
      }

      .pdr-right {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .pdr-sales {
        font-size: 14px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
      }

      /* TOHFA TABLE */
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

      .cell-total,
      .cell-bold-ink,
      .font-bold-ink {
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

      .type-pill.type-purchase {
        background: #fbeede;
        color: #a8610f;
        border: 1px solid #f6d9b3;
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

      .status-completed,
      .status-in-stock,
      .status-paid,
      .status-delivered {
        background: #e6f5ed;
        color: #1e8e5a;
        border: 1px solid #bfe4cf;
      }

      .status-received {
        background: #e6fffa;
        color: #0d9488;
        border: 1px solid #99f6e4;
      }

      .status-po-created,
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

      .status-pending,
      .status-pending-packing {
        background: #fdf3dc;
        color: #b45309;
        border: 1px solid #f6d9b3;
      }

      .status-out-for-delivery,
      .status-out-delivery {
        background: #eef2ff;
        color: #4f46e5;
        border: 1px solid #c7d2fe;
      }

      .status-cancelled {
        background: #fdecec;
        color: #b3261e;
        border: 1px solid #f3c1c1;
      }

      .grade-pill {
        display: inline-block;
        padding: 2px 9px;
        border-radius: 10px;
        font-size: 11px;
        font-weight: 600;
      }

      .grade-pill.g1 {
        background: #e6f5ed;
        color: #1e8e5a;
        border: 1px solid #bfe4cf;
      }

      .grade-pill.g2 {
        background: #e4edf5;
        color: #2c6fb0;
        border: 1px solid #d7e8f5;
      }

      .grade-pill.g3 {
        background: #fdf3dc;
        color: #c98a02;
        border: 1px solid #f6d9b3;
      }

      /* MARKET DAY SALES FLAT CSS */
      .market-header {
        margin-bottom: 18px;
      }

      .warehouse-subtitle-pill {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-top: 6px;
        padding: 4px 28px 4px 10px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 8px;
        font-size: 12px;
        color: var(--tohfa-ink, #1d2420);
      }

      .warehouse-subtitle-pill .wh-home-icon {
        font-size: 15px;
      }

      .warehouse-inline-select {
        appearance: none;
        -webkit-appearance: none;
        border: none;
        background: transparent;
        font-size: 12px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        outline: none;
        padding-right: 4px;
      }

      .warehouse-subtitle-pill .wh-chevron {
        right: 7px;
        font-size: 16px;
      }

      .market-active-banner-card {
        background: #faf3eb;
        border: 1px solid #ebe5d8;
        border-radius: 14px;
        padding: 14px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 20px;
      }

      .banner-title-left {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .banner-cal-chip {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: #ffffff;
        border: 1px solid #ebd8c0;
        color: var(--tohfa-brown, #8a4e15);
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .banner-cal-chip .material-symbols-outlined {
        font-size: 18px;
      }

      .banner-title-text {
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .banner-sub-text {
        font-size: 11.5px;
        color: var(--tohfa-slate, #5c6b63);
        margin-top: 2px;
      }

      .active-green-badge {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: #e6f5ed;
        color: #1e8e5a;
        border: 1px solid #bfe4cf;
        border-radius: 999px;
        padding: 4px 12px;
        font-size: 12px;
        font-weight: 600;
      }

      .status-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #1e8e5a;
      }

      .market-kpis-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
        margin-bottom: 22px;
      }

      .market-quick-actions-section {
        margin-bottom: 22px;
      }

      .market-qa-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
      }

      .market-two-cols-grid {
        display: grid;
        grid-template-columns: 1.75fr 1fr;
        gap: 18px;
        margin-bottom: 22px;
        align-items: stretch;
      }

      .card-table-wrapper {
        overflow-x: auto;
      }

      .market-avail-table thead tr th {
        background: #ffffff;
        padding: 11px 18px;
        border-bottom: 1px solid #f0eee7;
      }

      .market-avail-table tbody tr td {
        padding: 14px 18px;
        border-bottom: 1px solid #f0eee7;
        font-size: 13px;
      }

      .market-avail-table tbody tr td.text-right {
        text-align: right;
      }

      .market-summary-wrap {
        display: flex;
        flex-direction: column;
        height: 100%;
      }

      .summary-body-rows {
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        flex: 1;
      }

      .sum-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13px;
      }

      .sum-k {
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .sum-v {
        color: var(--tohfa-ink, #1d2420);
        font-weight: 700;
      }

      .previous-market-days-row {
        width: 100%;
        background: #faf5ee;
        padding: 12px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        border: none;
        border-top: 1px solid #ebe5d8;
        cursor: pointer;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        border-radius: 0;
        transition: background-color 0.15s ease;
      }

      .previous-market-days-row:hover {
        background: #f3eadc;
      }

      .prev-left {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .clock-icon {
        font-size: 17px;
        color: var(--tohfa-brown, #8a4e15);
      }

      .prev-arrow {
        font-size: 17px;
        color: var(--tohfa-amber, #e48932);
      }

      .transactions-section-wrap {
        margin-bottom: 30px;
      }

      .market-tx-toolbar {
        padding: 14px 18px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        flex-wrap: wrap;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .tx-search-box {
        position: relative;
        flex: 1;
        min-width: 240px;
      }

      .tx-search-icon {
        position: absolute;
        left: 12px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .tx-search-input {
        width: 100%;
        padding: 8px 12px 8px 38px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 12.5px;
        color: var(--tohfa-ink, #1d2420);
        background: #fafaf7;
        outline: none;
        box-sizing: border-box;
      }

      .tx-search-input:focus {
        border-color: var(--tohfa-amber, #e48932);
        background: #ffffff;
      }

      .tx-filters-group {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .tx-select-wrap {
        position: relative;
      }

      .tx-select {
        appearance: none;
        -webkit-appearance: none;
        padding: 7px 32px 7px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 12.5px;
        font-weight: 500;
        color: var(--tohfa-ink, #1d2420);
        background: #ffffff;
        height: 36px;
        outline: none;
        cursor: pointer;
      }

      .tx-select:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .tx-select-wrap.size-wrap .tx-select {
        padding-right: 30px;
        min-width: 68px;
      }

      .tx-chevron {
        position: absolute;
        right: 8px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .market-tx-table thead tr {
        background: #faf3eb;
      }

      .market-tx-table thead tr th {
        background: #faf3eb;
        padding: 11px 16px;
        color: #695b4c;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .market-tx-table tbody tr td {
        padding: 13px 16px;
        font-size: 12.5px;
      }

      .tx-id-cell {
        cursor: pointer;
        color: #a35817;
      }

      .tx-id-cell:hover {
        text-decoration: underline;
      }

      .tx-date-cell {
        color: var(--tohfa-slate, #5c6b63);
        font-size: 12px;
      }

      .tx-status-pill {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
      }

      .tx-status-pill.status-paid-pill {
        background: #e6f5ed;
        color: #1e8e5a;
        border: 1px solid #bfe4cf;
      }

      .tx-status-pill.status-pending-pill {
        background: #fef3c7;
        color: #b45309;
        border: 1px solid #fde68a;
      }

      .market-pagination-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 18px;
        border-top: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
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

      .page-num-btn {
        min-width: 32px;
        height: 32px;
        padding: 0 8px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: all 0.15s ease;
      }

      .page-num-btn:hover:not(.active):not(:disabled) {
        background: #faf5ee;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-amber-active, #a8610f);
      }

      .page-num-btn.active {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border-color: var(--tohfa-amber, #e48932);
      }

      /* ORDERS VIEW FLAT CSS */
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

      .filter-control-item.date-item {
        min-width: 200px;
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

      .date-picker-box {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 13px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        height: 38px;
        box-sizing: border-box;
        white-space: nowrap;
      }

      .cal-icon {
        font-size: 16px;
        color: var(--tohfa-brown, #8a4e15);
      }

      .date-text {
        font-size: 12.5px;
        font-weight: 500;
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

      /* HORECA Empty State & Footer */
      .empty-items-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 40px 20px;
        text-align: center;
      }

      .empty-items-icon {
        font-size: 36px;
        margin-bottom: 8px;
        opacity: 0.4;
      }

      .empty-items-text {
        font-size: 13px;
        color: var(--tohfa-slate, #5c6b63);
        margin-bottom: 14px;
      }

      .btn-add-item {
        padding: 8px 16px;
        border-radius: 8px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-add-item:hover {
        background: #faf5ee;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-amber-active, #a8610f);
      }

      .screen-id-footer {
        text-align: center;
        font-size: 11px;
        color: #9aa294;
        margin-top: 24px;
        padding-bottom: 16px;
      }

      @media (max-width: 1280px) {
        .kpi-cards-grid,
        .quick-actions-grid {
          grid-template-columns: repeat(3, 1fr);
        }
        .orders-kpis-grid {
          grid-template-columns: repeat(3, 1fr);
        }
        .dashboard-three-col-grid {
          grid-template-columns: 1fr;
        }
      }

      /* NEW SALE SCREEN (IMAGE 5) */
      .new-sale-grid {
        display: grid;
        grid-template-columns: 380px 1fr;
        gap: 20px;
        align-items: start;
      }

      .new-sale-left-col {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .form-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        padding: 18px 20px;
      }

      .form-card-title {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 12px 0;
      }

      .warehouse-tint-box {
        position: relative;
        background: #fbeede;
        border: 1px solid #f6d9b3;
        border-radius: 9px;
        padding: 10px 34px 10px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .warehouse-tint-select {
        appearance: none;
        -webkit-appearance: none;
        border: none;
        background: transparent;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        width: 100%;
        outline: none;
      }

      .box-chevron {
        position: absolute;
        right: 10px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .channel-options-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .channel-option-row {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 12px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .channel-option-row:hover {
        border-color: var(--tohfa-amber, #e48932);
      }

      .channel-option-row.selected {
        background: #fbeede;
        border-color: var(--tohfa-amber, #e48932);
      }

      .channel-mat-icon {
        font-size: 18px;
        color: var(--tohfa-brown, #8a4e15);
      }

      .channel-name {
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
      }

      .radio-indicator {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        border: 1.5px solid #c7bfa9;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .radio-indicator.checked {
        border-color: #e48932;
        border-width: 2px;
      }

      .radio-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #e48932;
      }

      .customer-select-box {
        position: relative;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 9px 34px 9px 12px;
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .cust-mat-icon {
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .customer-select {
        appearance: none;
        -webkit-appearance: none;
        border: none;
        background: transparent;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
        font-weight: 500;
        cursor: pointer;
        width: 100%;
        outline: none;
      }

      .products-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        padding: 22px 24px;
        min-height: 430px;
        display: flex;
        flex-direction: column;
      }

      .products-card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 20px;
      }

      .btn-select-products {
        background: #e48932;
        color: #ffffff;
        border: none;
        border-radius: 9px;
        padding: 9px 18px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-select-products:hover {
        background: #c97420;
      }

      .products-empty-state {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        margin: auto 0;
        padding: 60px 20px;
        text-align: center;
      }

      .empty-cart-icon {
        margin-bottom: 10px;
      }

      .empty-cart-mat {
        font-size: 52px;
        color: #d6d1c4;
      }

      .empty-title {
        font-size: 15px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 4px 0;
      }

      .empty-subtitle {
        font-size: 12.5px;
        color: #5c6b63;
        margin: 0;
      }

      .icon-trash-btn {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        color: #9aa294;
        width: 26px;
        height: 26px;
        border-radius: 6px;
        padding: 0;
        font-size: 12px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .icon-trash-btn:hover {
        background: #fdecec;
        border-color: #f3c1c1;
        color: #b3261e;
      }

      .sale-summary-bar {
        margin-top: 24px;
        padding-top: 18px;
        border-top: 1px solid #f0eee4;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .summary-breakdown {
        display: flex;
        align-items: center;
        gap: 20px;
        font-size: 13px;
      }

      .grand-val {
        color: #e48932;
        font-size: 18px;
        font-weight: 800;
      }

      .sale-actions {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      /* =================================================================== */
      /* SELECT PRODUCTS SCREEN STYLES (IMAGE 2) */
      /* =================================================================== */
      .select-prod-toolbar {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        padding: 12px 16px;
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 14px;
      }

      .search-input-box {
        position: relative;
        flex: 1;
        min-width: 260px;
      }

      .toolbar-search-input {
        width: 100%;
        padding: 8px 12px 8px 32px;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        font-size: 12.5px;
        outline: none;
      }

      .toolbar-search-input:focus {
        border-color: #e48932;
      }

      .search-icon {
        position: absolute;
        left: 10px;
        top: 8px;
        font-size: 12px;
        color: #9aa294;
      }

      .toolbar-select {
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        padding: 7px 12px;
        font-size: 12px;
        color: #1d2420;
        background: #ffffff;
        outline: none;
        cursor: pointer;
      }

      .btn-reset-light {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        padding: 7px 14px;
        font-size: 12px;
        color: #5c6b63;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .catalog-tab-pills {
        display: flex;
        gap: 10px;
        margin-bottom: 16px;
      }

      .cat-tab-pill {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 20px;
        padding: 7px 18px;
        font-size: 12.5px;
        font-weight: 600;
        color: #1d2420;
        cursor: pointer;
        transition: all 0.12s ease;
      }

      .cat-tab-pill.active {
        background: #e48932;
        border-color: #e48932;
        color: #ffffff;
      }

      .catalog-table-card {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        padding: 16px;
        margin-bottom: 64px;
      }

      .prod-identity-cell {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .prod-img-box {
        width: 32px;
        height: 32px;
        border-radius: 6px;
        background: #fdfaf6;
        border: 1px solid #f0eee4;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 16px;
      }

      .cell-sub-slate {
        font-size: 11px;
        color: #9aa294;
      }

      .stock-status-lbl {
        font-weight: 600;
        font-size: 11.5px;
      }

      .stock-status-lbl.status-available {
        color: #1e8e5a;
      }

      .stock-status-lbl.status-low {
        color: #c98a02;
      }

      .stepper-inline {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: #f0eee4;
        border-radius: 6px;
        padding: 2px 6px;
      }

      .step-btn {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 4px;
        width: 22px;
        height: 22px;
        font-weight: 700;
        cursor: pointer;
      }

      .step-num {
        font-size: 12px;
        font-weight: 700;
        min-width: 44px;
        text-align: center;
      }

      .empty-dash {
        color: #9aa294;
        padding-left: 20px;
      }

      .btn-catalog-add {
        background: #e48932;
        color: #ffffff;
        border: none;
        border-radius: 6px;
        padding: 6px 18px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-catalog-add:hover {
        background: #c97420;
      }

      .pill-added-mint {
        display: inline-block;
        background: #e6f5ed;
        color: #1e8e5a;
        border: 1px solid #bfe4cf;
        border-radius: 6px;
        padding: 5px 14px;
        font-size: 11.5px;
        font-weight: 700;
      }

      .catalog-bottom-bar {
        position: fixed;
        bottom: 0;
        left: 240px;
        right: 0;
        background: #fbeede;
        border-top: 1px solid #f6d9b3;
        padding: 12px 36px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        z-index: 100;
      }

      .selected-text-block {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .selected-count-title {
        font-size: 13.5px;
        font-weight: 700;
        color: #1d2420;
      }

      .selected-crops-sub {
        font-size: 11.5px;
        color: #8a4e15;
      }

      .btn-continue-orange {
        background: #e48932;
        color: #ffffff;
        border: none;
        border-radius: 8px;
        padding: 10px 24px;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-continue-orange:hover:not(:disabled) {
        background: #c97420;
      }

      .btn-continue-orange:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      /* =================================================================== */
      /* PAYMENT SCREEN STYLES (EXACT UI - SA-M8-S04b) */
      /* =================================================================== */
      .payment-two-col-grid {
        display: grid;
        grid-template-columns: 1.35fr 1fr;
        gap: 20px;
        align-items: stretch;
      }

      .payment-order-details-card,
      .payment-action-card {
        height: 100%;
        padding: 22px 24px;
      }

      .pay-section-heading {
        font-size: 14.5px;
        font-weight: 800;
        color: #5c3410;
        margin: 0;
      }

      .card-header-with-badge {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 14px;
      }

      .order-id-peach-badge {
        background: #fbeede;
        color: #8a4e15;
        border: 1px solid #f6d9b3;
        border-radius: 8px;
        padding: 5px 12px;
        font-size: 11.5px;
        font-weight: 700;
      }

      .customer-info-row {
        display: grid;
        grid-template-columns: auto 1fr 1fr;
        align-items: center;
        gap: 14px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 13px 16px;
      }

      .cust-avatar-pill {
        width: 34px;
        height: 34px;
        border-radius: 50%;
        background: #fbeede;
        color: #8a4e15;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .cust-avatar-pill .material-symbols-outlined {
        font-size: 18px;
      }

      .cust-details-block,
      .cust-id-block {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .cust-lbl {
        font-size: 10.5px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .cust-name-val {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .cust-id-val {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .payment-items-table-box {
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        overflow: hidden;
        background: #ffffff;
      }

      .payment-items-table thead tr {
        background: #faf3eb;
      }

      .payment-items-table thead tr th {
        background: #faf3eb;
        padding: 11px 14px;
        font-size: 10px;
        font-weight: 700;
        color: #695b4c;
        border-bottom: 1px solid #ebe5d8;
      }

      .payment-items-table tbody tr td {
        padding: 12px 14px;
        font-size: 13px;
        border-bottom: 1px solid #f0eee4;
      }

      .pay-prod-cell {
        display: inline-flex;
        align-items: center;
        gap: 10px;
      }

      .payment-totals-card-box {
        margin-top: 16px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .p-total-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13px;
      }

      .p-tot-lbl {
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .p-tot-val {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .total-due-highlight {
        background: #faf0e4;
        border: 1px solid #f4dec4;
        border-radius: 8px;
        padding: 12px 14px;
        margin-top: 6px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .p-due-lbl {
        font-size: 13.5px;
        font-weight: 800;
        color: #5c3410;
      }

      .p-due-val {
        font-size: 16px;
        font-weight: 800;
        color: #5c3410;
      }

      /* HERO AMOUNT BOX */
      .hero-amount-box {
        background: #faf0e4;
        border: 1px solid #f4dec4;
        border-radius: 10px;
        padding: 22px 18px;
        text-align: center;
        margin-bottom: 18px;
      }

      .hero-amount-num {
        font-size: 30px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
        line-height: 1.1;
      }

      .hero-amount-sub {
        font-size: 10px;
        font-weight: 700;
        color: var(--tohfa-slate, #5c6b63);
        letter-spacing: 0.06em;
        margin-top: 4px;
      }

      .pay-field-lbl {
        display: block;
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin-bottom: 6px;
      }

      .payment-methods-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 10px;
      }

      .pay-method-btn {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        color: var(--tohfa-ink, #1d2420);
        border-radius: 10px;
        padding: 12px 6px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 5px;
        cursor: pointer;
        transition: all 0.14s ease;
      }

      .pay-method-btn:hover {
        background: #faf7f0;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-ink, #1d2420);
      }

      .pay-method-btn.active,
      .pay-method-btn.active:hover {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .pay-method-mat {
        font-size: 18px;
      }

      .pay-method-name {
        font-size: 12px;
        font-weight: 700;
      }

      .amount-received-input-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }

      .amount-input-box {
        width: 100%;
        padding: 11px 36px 11px 14px;
        border: 1.5px solid var(--tohfa-amber, #e48932);
        border-radius: 10px;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        font-weight: 800;
        font-size: 16px;
        outline: none;
        box-sizing: border-box;
      }

      .currency-rupee-hint {
        position: absolute;
        right: 14px;
        color: var(--tohfa-muted, #9aa294);
        font-size: 13px;
        font-weight: 700;
        pointer-events: none;
      }

      .change-display-card {
        background: #e6f5ed;
        border: 1px solid #c5e8d5;
        border-radius: 10px;
        padding: 12px 16px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .change-lbl {
        font-size: 11.5px;
        color: #1e8e5a;
        font-weight: 600;
      }

      .change-num {
        font-size: 19px;
        font-weight: 800;
        color: #1e8e5a;
      }

      .pay-summary-section {
        margin: 16px 0 18px 0;
      }

      .pay-summary-heading {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 8px 0;
      }

      .payment-summary-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 14px 16px;
      }

      .pay-summary-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .ps-k {
        display: block;
        font-size: 10.5px;
        color: var(--tohfa-muted, #9aa294);
        margin-bottom: 2px;
      }

      .ps-v {
        font-size: 14px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
      }

      .btn-confirm-payment-full {
        width: 100%;
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 10px;
        padding: 13px 20px;
        font-size: 14px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: background-color 0.15s ease;
      }

      .btn-confirm-payment-full:hover {
        background: var(--tohfa-amber-hover, #c97420);
      }

      .btn-confirm-payment-full .material-symbols-outlined {
        font-size: 18px;
      }

      /* =================================================================== */
      /* MODAL: UPI PAYMENT (IMAGE 4: SA-M8-S04b1) */
      /* =================================================================== */
      .upi-modal-card {
        max-width: 640px;
      }

      .upi-body-grid {
        display: grid;
        grid-template-columns: 224px 1fr;
        gap: 24px;
        align-items: start;
      }

      .qr-code-graphic {
        width: 210px;
        height: 210px;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        background: #ffffff;
        padding: 16px;
        box-sizing: border-box;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .qr-pattern-box {
        width: 100%;
        height: 100%;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .qr-finder-tr,
      .qr-finder-bl {
        position: absolute;
        width: 78px;
        height: 78px;
        background: #1d2420;
        border-radius: 8px;
      }

      .qr-finder-tr {
        top: 6px;
        right: 6px;
      }

      .qr-finder-bl {
        bottom: 6px;
        left: 6px;
      }

      .qr-center-brand {
        position: relative;
        z-index: 2;
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 6px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 800;
        color: #1e8e5a;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
      }

      .upi-status-badges {
        display: flex;
        flex-direction: row;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
        margin-top: 12px;
      }

      .pill-awaiting-payment {
        background: #fdf3dc;
        color: #c98a02;
        border: 1px solid #f6d9b3;
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .await-dot {
        font-size: 9px;
      }

      .pill-timer {
        background: #fdecec;
        color: #b3261e;
        border: 1px solid #f3c1c1;
        border-radius: 8px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .pill-timer .material-symbols-outlined {
        font-size: 13px;
      }

      .upi-apps-label {
        font-size: 11px;
        font-weight: 600;
        color: #5c6b63;
        margin-top: 14px;
        margin-bottom: 6px;
      }

      .upi-apps-row {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }

      .upi-app-pill {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 6px;
        padding: 5px 10px;
        font-size: 11px;
        font-weight: 700;
        color: #1d2420;
      }

      .upi-amount-box {
        background: #faf0e4;
        border: 1px solid #f4dec4;
        border-radius: 10px;
        padding: 14px 16px;
        margin-bottom: 14px;
      }

      .amt-lbl {
        display: block;
        font-size: 11.5px;
        color: #8a4e15;
        font-weight: 600;
      }

      .amt-num {
        font-size: 24px;
        font-weight: 800;
        color: #1d2420;
      }

      .upi-meta-rows {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .u-meta-item {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12.5px;
        padding-bottom: 8px;
        border-bottom: 1px solid #f0eee4;
      }

      .u-k {
        color: #5c6b63;
      }

      /* =================================================================== */
      /* MODAL: CARD PAYMENT (IMAGE 5) */
      /* =================================================================== */
      .card-modal-card {
        max-width: 540px;
      }

      .pos-icon-circle {
        width: 88px;
        height: 88px;
        border-radius: 50%;
        background: #faf0e4;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0 auto 14px auto;
      }

      .pos-machine-glyph {
        font-size: 40px;
        color: #6b3a10;
      }

      .pos-ready-title {
        font-size: 18px;
        font-weight: 800;
        margin: 0 0 4px 0;
      }

      .pos-ready-subtitle {
        font-size: 13px;
        color: #5c6b63;
        margin: 0 0 18px 0;
      }

      .pos-instructions-card {
        background: #fbeede;
        border: 1px solid #f6d9b3;
        border-radius: 10px;
        padding: 14px 18px;
        display: flex;
        flex-direction: column;
        gap: 12px;
        text-align: left;
        margin-bottom: 18px;
      }

      .pos-step-row {
        display: flex;
        align-items: flex-start;
        gap: 12px;
      }

      .pos-step-badge {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: #e48932;
        color: #ffffff;
        font-size: 11px;
        font-weight: 800;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .pos-step-text {
        font-size: 12.5px;
        color: #1d2420;
        line-height: 1.35;
      }

      .pos-meta-two-cards {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
        text-align: left;
      }

      .pos-meta-box {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        padding: 10px 14px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .pos-m-lbl {
        font-size: 11px;
        color: #9aa294;
      }

      .pos-m-val-orange {
        font-size: 18px;
        font-weight: 800;
        color: #e48932;
      }

      .pos-m-val {
        font-size: 15px;
        font-weight: 700;
        color: #1d2420;
      }

      /* HORECA / B2B & MODALS STYLES (IMAGES 1, 2, 3, 4) */
      .step-badge {
        background: #faf3eb;
        border: 1px solid #ebe5d8;
        color: #8a4e15;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.4px;
        padding: 6px 14px;
        border-radius: 9px;
      }

      .req-star {
        color: #b3261e;
      }

      .horeca-form-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
        align-items: start;
        margin-bottom: 24px;
      }

      .horeca-left-col,
      .horeca-right-col {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }

      .field-block {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-bottom: 14px;
      }

      .form-field-lbl {
        font-size: 11.5px;
        font-weight: 600;
        color: #5c6b63;
      }

      .select-field-box {
        position: relative;
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 9px;
        display: flex;
        align-items: center;
      }

      .field-native-select {
        appearance: none;
        -webkit-appearance: none;
        border: none;
        background: transparent;
        font-size: 13px;
        font-weight: 600;
        color: #1d2420;
        width: 100%;
        padding: 10px 32px 10px 12px;
        outline: none;
        cursor: pointer;
      }

      .segmented-pills-row {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }

      .seg-pill {
        background: #faf8f2;
        border: 1px solid #e4e0d3;
        color: #1d2420;
        border-radius: 8px;
        padding: 7px 16px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .seg-pill:hover {
        background: #fdf6ec;
        border-color: #e48932;
        color: #8a4e15;
      }

      .seg-pill.selected {
        background: #fbeede;
        border-color: #e48932;
        color: #8a4e15;
        font-weight: 700;
      }

      .seg-pill-orange {
        background: #faf8f2;
        border: 1px solid #e4e0d3;
        color: #1d2420;
        border-radius: 8px;
        padding: 7px 18px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .seg-pill-orange:hover {
        background: #fdf6ec;
        border-color: #e48932;
        color: #8a4e15;
      }

      .seg-pill-orange.active-solid,
      .seg-pill-orange.active-solid:hover {
        background: #e48932;
        border-color: #e48932;
        color: #ffffff;
        font-weight: 700;
      }

      .text-input-field {
        width: 100%;
        border: 1px solid #e4e0d3;
        border-radius: 9px;
        padding: 10px 12px;
        font-size: 13px;
        color: #1d2420;
        background: #ffffff;
        outline: none;
        box-sizing: border-box;
      }

      .text-input-field:focus,
      .notes-textarea:focus {
        border-color: #e48932;
      }

      .two-fields-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .notes-textarea {
        width: 100%;
        border: 1px solid #e4e0d3;
        border-radius: 9px;
        padding: 10px 12px;
        font-size: 12.5px;
        color: #1d2420;
        background: #ffffff;
        outline: none;
        box-sizing: border-box;
        resize: vertical;
      }

      .fulfilment-mode-switch {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .mode-switch-btn {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        color: #1d2420;
        border-radius: 9px;
        padding: 10px 14px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }

      .mode-switch-btn:hover {
        background: #faf8f2;
        border-color: #e48932;
      }

      .mode-switch-btn.active,
      .mode-switch-btn.active:hover {
        background: #e48932;
        border-color: #e48932;
        color: #ffffff;
      }

      .order-items-card-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 12px;
      }

      .empty-items-mat {
        font-size: 38px;
        color: #c7bfa9;
        margin-bottom: 6px;
      }

      .btn-add-item-sm {
        padding: 5px 12px;
        border-radius: 8px;
        border: 1px solid #e4e0d3;
        background: #faf8f2;
        color: #8a4e15;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-add-item-sm:hover {
        background: #fbeede;
        border-color: #e48932;
      }

      .horeca-bottom-bar {
        background: #fbeede;
        border: 1px solid #f6d9b3;
        border-radius: 14px;
        padding: 14px 24px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 8px;
      }

      .bar-left-summary {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .bar-cart-mat {
        font-size: 20px;
        color: #8a4e15;
      }

      .bar-items-count {
        font-size: 13.5px;
        font-weight: 600;
        color: #1d2420;
      }

      .bar-divider {
        width: 1px;
        height: 18px;
        background: #e4c9a3;
      }

      .bar-total-amount {
        font-size: 18px;
        font-weight: 800;
        color: #1d2420;
      }

      .btn-review-order {
        background: #e48932;
        color: #ffffff;
        border: none;
        border-radius: 10px;
        padding: 10px 22px;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }

      .btn-review-order:hover {
        background: #c97420;
      }

      .btn-review-order .material-symbols-outlined {
        font-size: 18px;
      }

      /* ADD HORECA ITEM MODAL (IMAGE 2) */
      .add-horeca-item-modal {
        max-width: 460px;
      }

      .add-item-field {
        position: relative;
        margin-bottom: 16px;
      }

      .add-item-lbl {
        display: block;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        margin-bottom: 6px;
      }

      .searchable-select-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 10px 14px;
        display: flex;
        align-items: center;
        gap: 10px;
        cursor: pointer;
      }

      .searchable-select-box.open {
        border: 1.5px solid var(--tohfa-amber, #e48932);
      }

      .ssb-icon {
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .ssb-text-col {
        display: flex;
        flex-direction: column;
        flex: 1;
      }

      .ssb-placeholder {
        font-size: 10.5px;
        color: var(--tohfa-muted, #9aa294);
        line-height: 1.2;
      }

      .ssb-val {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .ssb-chevron {
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .ssb-dropdown-menu {
        margin-top: 6px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        overflow: hidden;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.08);
      }

      .ssb-option-row {
        width: 100%;
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: none;
        border-bottom: 1px solid #f0eee4;
        border-radius: 0;
        padding: 11px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 13px;
        font-weight: 500;
        text-align: left;
        cursor: pointer;
      }

      .ssb-option-row:last-child {
        border-bottom: none;
      }

      .ssb-option-row:hover {
        background: #faf7f0;
        color: var(--tohfa-ink, #1d2420);
      }

      .ssb-option-row.selected,
      .ssb-option-row.selected:hover {
        background: #fbeede;
        color: var(--tohfa-ink, #1d2420);
        font-weight: 700;
      }

      .ssb-check {
        font-size: 17px;
        color: #1e8e5a;
      }

      .qty-stepper-row {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 20px;
        padding: 8px 0;
      }

      .qty-circle-btn {
        width: 34px;
        height: 34px;
        padding: 0;
        border-radius: 50%;
        background: #fbeede;
        border: 1px solid #f6d9b3;
        color: #8a4e15;
        font-size: 18px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .qty-circle-btn:hover {
        background: #e48932;
        border-color: #e48932;
        color: #ffffff;
      }

      .qty-display-val {
        font-size: 15px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
        min-width: 64px;
        text-align: center;
      }

      .add-item-price-box {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 14px 16px;
        margin-top: 6px;
      }

      .aip-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .aip-lbl {
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .aip-val {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .aip-divider {
        height: 1px;
        background: #f0eee4;
        margin: 10px 0;
      }

      .aip-total-lbl {
        font-size: 13px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .aip-total-val {
        font-size: 15px;
        font-weight: 800;
        color: #e48932;
      }

      .add-item-footer {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .btn-add-to-order-outline {
        background: #faf5ee;
        border: 1.5px solid #e48932;
        color: #8a4e15;
        border-radius: 10px;
        padding: 10px 16px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      .btn-add-to-order-outline:hover {
        background: #e48932;
        color: #ffffff;
      }

      .btn-add-to-order-outline .material-symbols-outlined {
        font-size: 17px;
      }

      .btn-cancel-plain {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        color: #1d2420;
        border-radius: 10px;
        padding: 10px 16px;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-cancel-plain:hover {
        background: #faf9f5;
        border-color: #c7bfa9;
        color: #1d2420;
      }

      /* REVIEW ORDER MODAL (IMAGE 3) */
      .review-order-modal {
        max-width: 780px;
      }

      .header-right-badges {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .modal-icon-chip {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: #fbeede;
        border: 1px solid #f6d9b3;
        color: #8a4e15;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .modal-icon-chip .material-symbols-outlined {
        font-size: 18px;
      }

      .modal-subtitle {
        margin: 2px 0 0 0;
        font-size: 12px;
        color: #5c6b63;
      }

      .review-two-cards-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
        margin-bottom: 16px;
      }

      .review-subcard {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        padding: 16px;
      }

      .subcard-title {
        font-size: 13px;
        font-weight: 700;
        color: #1d2420;
        margin: 0 0 12px 0;
      }

      .review-info-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .info-k {
        display: block;
        font-size: 10.5px;
        color: #9aa294;
        margin-bottom: 2px;
      }

      .info-v {
        font-size: 12.5px;
        color: #1d2420;
      }

      .review-items-section {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        overflow: hidden;
        margin-bottom: 16px;
      }

      .subcard-title-peach {
        background: #faf3eb;
        border-bottom: 1px solid #ebe5d8;
        padding: 11px 16px;
        font-size: 12.5px;
        font-weight: 700;
        color: #4a3e31;
        margin: 0;
      }

      .review-prod-cell {
        display: inline-flex;
        align-items: center;
        gap: 10px;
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

      .empty-review-items-td {
        text-align: center;
        padding: 24px 16px !important;
        color: #5c6b63;
      }

      .review-bottom-cards-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
      }

      .review-bottom-card {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        overflow: hidden;
      }

      .review-total-body {
        background: #faf3eb;
        padding: 18px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .total-heading-label {
        font-size: 13px;
        font-weight: 700;
        color: #4a3e31;
      }

      .total-big-val {
        font-size: 20px;
        font-weight: 800;
        color: #8a4e15;
      }

      .review-payment-body {
        padding: 16px;
      }

      .notes-split {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .notes-k {
        display: block;
        font-size: 10.5px;
        color: #9aa294;
        margin-bottom: 2px;
      }

      .notes-v {
        font-size: 13px;
        color: #1d2420;
      }

      .review-modal-footer {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .btn-place-order-wide {
        flex: 1;
        background: #e48932;
        color: #ffffff;
        border: none;
        border-radius: 10px;
        padding: 11px 20px;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      .btn-place-order-wide:hover {
        background: #c97420;
      }

      .btn-place-order-wide .material-symbols-outlined {
        font-size: 18px;
      }

      /* ORDER CREATED CONFIRMATION (IMAGE 4) */
      .order-created-modal {
        max-width: 480px;
      }

      .text-center {
        text-align: center;
      }

      .success-checkmark-circle {
        width: 56px;
        height: 56px;
        border-radius: 50%;
        background: #e6f5ed;
        border: 1px solid #bfe4cf;
        color: #1e8e5a;
        display: flex;
        align-items: center;
        justify-content: center;
        margin: 0 auto 12px auto;
      }

      .success-checkmark-circle .material-symbols-outlined {
        font-size: 28px;
      }

      .success-title {
        font-size: 18px;
        font-weight: 800;
        color: #1d2420;
        margin: 0 0 4px 0;
      }

      .success-subtitle {
        font-size: 12.5px;
        color: #5c6b63;
        margin: 0;
      }

      .created-details-card {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        padding: 18px 20px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 16px;
        text-align: left;
        margin-top: 16px;
      }

      .detail-col {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .c-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .c-k {
        font-size: 10.5px;
        color: #9aa294;
        font-weight: 600;
      }

      .c-v {
        font-size: 13px;
        color: #1d2420;
      }

      .footer-three-btns {
        display: flex;
        gap: 10px;
        justify-content: space-between;
      }

      .flex-btn {
        flex: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        white-space: nowrap;
      }

      .flex-btn .material-symbols-outlined {
        font-size: 16px;
      }

      .btn-outline-modal {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        color: #1d2420;
        border-radius: 9px;
        padding: 9px 14px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
      }

      .btn-outline-modal:hover {
        background: #faf9f5;
        border-color: #c7bfa9;
        color: #1d2420;
      }

      /* COMMON MODAL */
      .modal-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(29, 36, 32, 0.45);
        backdrop-filter: blur(2px);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
        padding: 20px;
      }

      .modal-card {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 16px;
        width: 100%;
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.25);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }

      .modal-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px 22px;
        border-bottom: 1px solid #f0eee4;
      }

      .modal-title-with-pill {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .modal-title {
        font-size: 16px;
        font-weight: 700;
        color: #1d2420;
        margin: 0;
      }

      .modal-close-btn {
        background: transparent;
        border: none;
        color: #9aa294;
        font-size: 16px;
        padding: 4px 8px;
        border-radius: 6px;
        cursor: pointer;
      }

      .modal-close-btn:hover {
        background: #faf7f0;
        color: #1d2420;
      }

      .modal-body {
        padding: 20px 24px;
        max-height: 74vh;
        overflow-y: auto;
      }

      .modal-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 12px;
        padding: 16px 24px;
        border-top: 1px solid #f0eee4;
        background: #faf9f5;
      }

      .modal-footer-split {
        background: #ffffff;
        justify-content: space-between;
      }

      .modal-cta-expand {
        flex: 1;
        padding: 11px 18px;
        font-size: 13.5px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      .btn-cancel {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 9px;
        padding: 9px 16px;
        font-size: 13px;
        font-weight: 600;
        color: #5c6b63;
        cursor: pointer;
      }

      .btn-cancel:hover {
        background: #faf9f5;
        border-color: #c7bfa9;
        color: #1d2420;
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

      /* =================================================================== */
      /* NEW SCREENS: CONFIRMATION, INVOICE, SALE DETAILS, PO & GR DETAILS   */
      /* =================================================================== */
      .sale-confirmation-modal-card {
        max-width: 700px;
        width: 100%;
        background: #ffffff;
        border-radius: 16px;
      }

      .sale-completed-green-banner {
        background: #eaf7ee;
        border: 1px solid #c6ecd0;
        color: #1e7e34;
        border-radius: 10px;
        padding: 12px 18px;
        font-weight: 700;
        font-size: 15px;
        display: flex;
        align-items: center;
        gap: 10px;
        margin-bottom: 16px;
      }

      .check-circle-icon {
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: #1e7e34;
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        font-weight: bold;
      }

      .confirm-two-cards-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
      }

      .confirm-subcard {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 12px;
        padding: 14px 16px;
      }

      .confirm-subcard-title {
        font-size: 13px;
        font-weight: 700;
        color: #1d2420;
        margin: 0 0 10px 0;
      }

      .confirm-info-grid-2x2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 10px;
      }

      .confirm-info-row-3 {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .customer-avatar-row {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .customer-avatar-circle {
        width: 40px;
        height: 40px;
        border-radius: 50%;
        background: #f4ede4;
        color: #5c6b63;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 18px;
        flex-shrink: 0;
      }

      .customer-avatar-meta {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .customer-avatar-meta .c-name {
        font-size: 14px;
        color: #1d2420;
      }

      .customer-avatar-meta .c-id {
        font-size: 12px;
        color: #7a8981;
      }

      .confirm-products-section {
        margin-top: 14px;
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

      .badge-grade1-green {
        background: #eaf7ee;
        color: #1e7e34;
        padding: 3px 10px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 600;
        display: inline-block;
      }

      .badge-paid-pill {
        background: #eaf7ee;
        color: #1e7e34;
        padding: 3px 10px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 700;
        display: inline-block;
      }

      .badge-completed-green {
        background: #eaf7ee;
        color: #1e7e34;
        padding: 3px 12px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
      }

      .badge-closed-gray {
        background: #f0eee8;
        color: #5c6b63;
        padding: 3px 12px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
      }

      .badge-accepted-green {
        background: #eaf7ee;
        color: #1e7e34;
        padding: 3px 12px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
      }

      .badge-confirmed-green {
        background: #eaf7ee;
        color: #1e7e34;
        padding: 3px 12px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
        display: inline-block;
      }

      .badge-pending-amber {
        background: #fef3c7;
        color: #b45309;
        padding: 3px 10px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 700;
        display: inline-block;
      }

      .order-summary-top-banner-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 14px;
      }

      .order-assignment-flex-row {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .custom-assignment-select {
        width: 100%;
        padding: 10px 14px;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        background: #ffffff;
        font-size: 14px;
        color: #1d2420;
        font-family: inherit;
        outline: none;
      }

      .vt-bullet-gray {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: #f0eee8;
        color: #7a8981;
        font-size: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .vt-time-right {
        margin-left: auto;
        font-size: 12px;
        color: #7a8981;
        font-weight: 600;
      }

      /* TOHFA INVOICE BRAND BANNER */
      .invoice-brand-banner {
        background: #faf0e4;
        border: 1px solid #f4dec4;
        border-radius: 14px;
        padding: 22px 24px;
        text-align: center;
        margin-bottom: 22px;
      }

      .brand-shield-logo {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        font-weight: 800;
        font-size: 18px;
        color: #e48932;
      }

      .banner-subtext {
        font-size: 12px;
        color: #7a8981;
        margin-top: 4px;
      }

      .banner-inv-title {
        font-size: 18px;
        font-weight: 800;
        color: #1d2420;
        margin-top: 10px;
      }

      /* INVOICE TWO COLUMN */
      .invoice-two-col-layout {
        display: grid;
        grid-template-columns: 2fr 1fr;
        gap: 20px;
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

      .invoice-info-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
      }

      .inv-field {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .inv-k {
        font-size: 12px;
        color: #7a8981;
      }

      .inv-v {
        font-size: 14px;
        color: #1d2420;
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

      .total-highlight-banner {
        background: #fdf5ec;
        border: 1px solid #f2ddc5;
        border-radius: 10px;
        padding: 12px 16px;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .total-highlight-banner .tot-lbl {
        font-size: 15px;
        font-weight: 700;
        color: #1d2420;
      }

      .total-highlight-banner .tot-val {
        font-size: 22px;
        font-weight: 800;
        color: #e48932;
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

      .vt-bullet-green {
        width: 20px;
        height: 20px;
        border-radius: 50%;
        background: #1e7e34;
        color: #ffffff;
        font-size: 11px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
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

      .vt-date {
        font-size: 12px;
        color: #7a8981;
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

      .invoice-status-dot-text {
        font-size: 12px;
        color: #1e7e34;
        font-weight: 600;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .dot-green {
        color: #1e7e34;
        font-size: 10px;
      }

      /* SALE DETAILS */
      .sale-details-top-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 20px;
      }

      .sale-info-grid-4 {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: 12px;
      }

      .customer-card-three-items {
        display: flex;
        align-items: center;
        gap: 20px;
      }

      .sale-three-cards-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 20px;
      }

      .btn-outline-full-card {
        width: 100%;
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        padding: 10px 14px;
        font-size: 13px;
        font-weight: 600;
        color: #1d2420;
        cursor: pointer;
      }

      .btn-outline-full-card:hover {
        background: #fbf9f4;
      }

      /* HORIZONTAL STEPPER TIMELINE */
      .horizontal-stepper-timeline {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 14px 10px;
      }

      .hst-node {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 6px;
      }

      .hst-circle-green {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: #1e7e34;
        color: #ffffff;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
      }

      .hst-line-green {
        flex: 1;
        height: 2px;
        background: #1e7e34;
        margin: 0 10px;
        align-self: center;
      }

      .hst-step-title {
        font-size: 12px;
        color: #1d2420;
      }

      .hst-step-time {
        font-size: 11px;
        color: #7a8981;
      }

      /* PURCHASE ORDER DETAILS */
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

      /* ORD-1024 ORDER DETAIL EXACT UI STYLES */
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

      .ord-assign-select-wrap {
        position: relative;
        flex: 1;
      }

      .ord-assign-select-wrap .custom-assignment-select {
        appearance: none;
        -webkit-appearance: none;
        padding-right: 34px;
      }

      .ord-assign-chevron {
        position: absolute;
        right: 10px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: #5c6b63;
        pointer-events: none;
      }

      .btn-ord-report {
        width: 100%;
        background: #ffffff;
        border: 1px solid #f6d9b3;
        color: #c05621;
        border-radius: 9px;
        padding: 10px 14px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      .btn-ord-report:hover {
        background: #fdf6ec;
        border-color: #e48932;
        color: #9c4221;
      }

      .btn-ord-cancel {
        width: 100%;
        background: #ffffff;
        border: 1px solid #f3c1c1;
        color: #b3261e;
        border-radius: 9px;
        padding: 10px 14px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
      }

      .btn-ord-cancel:hover {
        background: #fdecec;
        border-color: #b3261e;
        color: #8c1d18;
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

      .vt-dot-gray {
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #e4e0d3;
        flex-shrink: 0;
      }

      .btn-assign-warehouse-outline {
        width: 100%;
        background: #ffffff;
        border: 1px solid #d5cebd;
        color: #1d2420;
        border-radius: 10px;
        padding: 12px 16px;
        font-size: 13.5px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        transition: border-color 0.15s ease, background-color 0.15s ease;
      }

      .btn-assign-warehouse-outline:hover {
        background: #fdf6ec;
        border-color: #e48932;
        color: #8a4e15;
      }

      .badge-cancelled-red {
        background: #fdecec;
        color: #b3261e;
        padding: 3px 12px;
        border-radius: 12px;
        font-size: 12px;
        font-weight: 700;
        display: inline-block;
      }

      .ord-qa-modal-card {
        max-width: 540px;
      }

      .modal-icon-chip-danger {
        background: #fdecec;
        border-color: #f3c1c1;
        color: #b3261e;
      }

      .ord-qa-summary-strip {
        background: #faf0e4;
        border: 1px solid #f4dec4;
        border-radius: 10px;
        padding: 12px 16px;
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
        align-items: center;
      }

      .ord-qa-form-grid {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .ord-severity-pills {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 8px;
      }

      .ord-sev-btn {
        background: #ffffff;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 12.5px;
        font-weight: 600;
        color: #5c6b63;
        cursor: pointer;
        transition: all 0.14s ease;
      }

      .ord-sev-btn:hover {
        border-color: #e48932;
        color: #1d2420;
      }

      .ord-sev-btn.active {
        background: #fbeede;
        border-color: #e48932;
        color: #8a4e15;
        font-weight: 700;
      }

      .ord-qa-textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 10px 12px;
        border: 1px solid #e4e0d3;
        border-radius: 8px;
        background: #ffffff;
        font-family: inherit;
        font-size: 13px;
        color: #1d2420;
        resize: vertical;
        outline: none;
      }

      .ord-qa-textarea:focus {
        border-color: #e48932;
      }

      .ord-cancel-warning-box {
        background: #fdecec;
        border: 1px solid #f3c1c1;
        border-radius: 10px;
        padding: 12px 14px;
        display: flex;
        align-items: flex-start;
        gap: 10px;
        color: #b3261e;
      }

      .ord-cancel-warning-box .material-symbols-outlined {
        font-size: 20px;
        flex-shrink: 0;
        margin-top: 1px;
      }

      .ord-cancel-warning-box strong {
        display: block;
        font-size: 13px;
        margin-bottom: 2px;
      }

      .ord-cancel-warning-box p {
        margin: 0;
        font-size: 12px;
        color: #8c1d18;
        line-height: 1.4;
      }

      .btn-danger-solid {
        background: #b3261e;
        color: #ffffff;
        border: none;
        border-radius: 9px;
        padding: 10px 18px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: background-color 0.15s ease;
      }

      .btn-danger-solid:hover {
        background: #8c1d18;
      }

      .btn-ord-cancel:disabled {
        opacity: 0.55;
        cursor: not-allowed;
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

      /* GOODS RECEIPT DETAILS */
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

      .confirm-split-footer {
        display: flex;
        gap: 12px;
        justify-content: space-between;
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

      .check-circle-mat {
        font-size: 20px;
        color: #1e7e34;
      }

      .inline-ico-val {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .inline-ico-val .material-symbols-outlined,
      .photo-file-chip .material-symbols-outlined {
        font-size: 15px;
        color: #8a4e15;
      }

      .qc-glyph {
        font-size: 18px;
        color: #8a4e15;
      }

      .qc-icon-title {
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .qc-glyph {
        font-size: 16px;
      }

      .qc-name {
        font-size: 13px;
        color: #1d2420;
      }

      .qc-sub {
        font-size: 11px;
        color: #7a8981;
        display: block;
      }

      .badge-pass-green {
        background: #eaf7ee;
        color: #1e7e34;
        padding: 3px 12px;
        border-radius: 12px;
        font-size: 11px;
        font-weight: 700;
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

      .queued-inventory-banner {
        background: #eaf7ee;
        border: 1px solid #c6ecd0;
        border-radius: 8px;
        padding: 12px 16px;
        color: #1e7e34;
        font-size: 13px;
        font-weight: 600;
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

      .photo-file-chip {
        background: #f0eee8;
        color: #1d2420;
        padding: 4px 10px;
        border-radius: 6px;
        font-size: 12px;
        font-weight: 600;
      }

      .screen-footer-tag {
        margin-top: 32px;
        text-align: center;
        font-size: 11px;
        color: #7a8981;
      }

      @media (max-width: 1200px) {
        .kpi-cards-grid,
        .quick-actions-grid {
          grid-template-columns: repeat(3, 1fr);
        }
        .new-sale-grid,
        .payment-two-col-grid,
        .dashboard-three-col-grid,
        .horeca-form-grid,
        .invoice-two-col-layout,
        .po-details-two-col-grid,
        .sale-details-top-grid,
        .sale-three-cards-grid,
        .gr-top-three-grid,
        .decision-kpi-boxes-grid {
          grid-template-columns: 1fr;
        }
        .catalog-bottom-bar,
        .horeca-bottom-bar {
          left: 0;
        }
      }

      @media (max-width: 768px) {
        .purchase-sales-container {
          padding: 0 0 64px 0;
        }
        .upi-body-grid,
        .review-two-cards-grid,
        .created-details-card,
        .pos-meta-two-cards {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class PurchaseSalesComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly currentView = signal<PurchaseSalesView>('dashboard');
  readonly selectedWarehouse = signal<string>('Coonoor Warehouse');
  readonly selectedCustomerName = signal<string>('Rajesh Kumar');
  readonly toastMessage = signal<string | null>(null);

  // =========================================================================
  // VIEW: NEW SALE & CATALOG PRODUCTS STATE (IMAGE 1 & 2)
  // =========================================================================
  readonly newSaleWarehouse = signal<string>('Coonoor Warehouse');
  readonly newSaleChannel = signal<'Direct Customer' | 'Live Market' | 'HORECA Orders' | 'B2B'>('Direct Customer');

  readonly catalogSearchQuery = signal<string>('');
  readonly catalogCropTypeFilter = signal<string>('All Crops');
  readonly catalogGradeFilter = signal<string>('All Grades');
  readonly catalogAvailabilityFilter = signal<string>('All');
  readonly catalogActiveTab = signal<'All' | 'Grade 1' | 'Grade 2' | 'Grade 3' | 'Low Stock'>('All');

  // Catalog products matching Image 2 exactly
  readonly catalogProducts = signal<CatalogProduct[]>([
    {
      id: 'cp-1',
      name: 'Tomato',
      category: 'Vegetables',
      grade: 'Grade 1',
      price: 100,
      availableQty: 48,
      stockStatus: 'Available',
      selectedQty: 10,
      isAdded: true,
    },
    {
      id: 'cp-2',
      name: 'Carrot',
      category: 'Vegetables',
      grade: 'Grade 1',
      price: 120,
      availableQty: 32,
      stockStatus: 'Available',
      selectedQty: 8,
      isAdded: true,
    },
    {
      id: 'cp-3',
      name: 'Beans',
      category: 'Vegetables',
      grade: 'Grade 2',
      price: 140,
      availableQty: 6,
      stockStatus: 'Low Stock',
      selectedQty: 5,
      isAdded: false,
    },
    {
      id: 'cp-4',
      name: 'Cabbage',
      category: 'Vegetables',
      grade: 'Grade 1',
      price: 80,
      availableQty: 75,
      stockStatus: 'Available',
      selectedQty: 10,
      isAdded: false,
    },
    {
      id: 'cp-5',
      name: 'Onion',
      category: 'Vegetables',
      grade: 'Grade 2',
      price: 90,
      availableQty: 60,
      stockStatus: 'Available',
      selectedQty: 10,
      isAdded: false,
    },
    {
      id: 'cp-6',
      name: 'Potato',
      category: 'Vegetables',
      grade: 'Grade 1',
      price: 85,
      availableQty: 115,
      stockStatus: 'Available',
      selectedQty: 10,
      isAdded: true,
    },
    {
      id: 'cp-7',
      name: 'Brinjal',
      category: 'Vegetables',
      grade: 'Grade 2',
      price: 110,
      availableQty: 18,
      stockStatus: 'Available',
      selectedQty: 5,
      isAdded: false,
    },
    {
      id: 'cp-8',
      name: 'Capsicum',
      category: 'Vegetables',
      grade: 'Grade 1',
      price: 160,
      availableQty: 22,
      stockStatus: 'Available',
      selectedQty: 5,
      isAdded: false,
    },
    {
      id: 'cp-9',
      name: 'Cauliflower',
      category: 'Vegetables',
      grade: 'Grade 2',
      price: 95,
      availableQty: 10,
      stockStatus: 'Low Stock',
      selectedQty: 5,
      isAdded: false,
    },
    {
      id: 'cp-10',
      name: 'Drumstick',
      category: 'Vegetables',
      grade: 'Grade 1',
      price: 130,
      availableQty: 40,
      stockStatus: 'Available',
      selectedQty: 5,
      isAdded: false,
    },
  ]);

  readonly filteredCatalogProducts = computed(() => {
    const q = this.catalogSearchQuery().trim().toLowerCase();
    const crop = this.catalogCropTypeFilter();
    const grade = this.catalogGradeFilter();
    const avail = this.catalogAvailabilityFilter();
    const tab = this.catalogActiveTab();

    return this.catalogProducts().filter((p) => {
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.grade.toLowerCase().includes(q);

      const matchCrop = crop === 'All Crops' || p.category === crop;
      const matchGrade = grade === 'All Grades' || p.grade === grade;
      const matchAvail = avail === 'All' || p.stockStatus === avail;

      let matchTab = true;
      if (tab === 'Grade 1') matchTab = p.grade === 'Grade 1';
      else if (tab === 'Grade 2') matchTab = p.grade === 'Grade 2';
      else if (tab === 'Grade 3') matchTab = p.grade === 'Grade 3';
      else if (tab === 'Low Stock') matchTab = p.stockStatus === 'Low Stock';

      return matchSearch && matchCrop && matchGrade && matchAvail && matchTab;
    });
  });

  readonly addedProductsList = computed(() => {
    return this.catalogProducts().filter((p) => p.isAdded);
  });

  readonly selectedProductsCount = computed(() => {
    return this.addedProductsList().length;
  });

  readonly selectedProductsTotal = computed(() => {
    return this.addedProductsList().reduce((acc, p) => acc + p.price * p.selectedQty, 0);
  });

  readonly selectedProductsSummaryString = computed(() => {
    return this.addedProductsList()
      .map((p) => `${p.name} (${p.selectedQty} KG)`)
      .join(', ');
  });

  // =========================================================================
  // VIEW: PAYMENT STATE (IMAGE 3, 4, 5)
  // =========================================================================
  readonly selectedPayMethod = signal<'Cash' | 'UPI' | 'Card' | 'Wallet'>('Cash');
  amountReceived = 500;
  readonly showUpiModal = signal<boolean>(false);
  readonly showCardModal = signal<boolean>(false);
  readonly showSaleConfirmationModal = signal<boolean>(false);

  // Line items for payment screen (matching Image 3)
  readonly paymentLineItems = signal<{ sNo: number; product: string; grade: string; qty: number; amount: number }[]>([
    { sNo: 1, product: 'Tomato', grade: 'Grade 1', qty: 2, amount: 200 },
    { sNo: 2, product: 'Carrot', grade: 'Grade 1', qty: 1, amount: 120 },
  ]);

  readonly paymentDueAmount = computed(() => {
    return this.paymentLineItems().reduce((acc, item) => acc + item.amount, 0);
  });

  readonly calculatedChange = computed(() => {
    return Math.max(0, this.amountReceived - this.paymentDueAmount());
  });

  // =========================================================================
  // VIEW: HORECA & B2B STATE (IMAGES 1, 2, 3, 4)
  // =========================================================================
  readonly horecaBusinessPrefill = signal<string>('');
  readonly horecaBusinessType = signal<'Hotel' | 'Restaurant' | 'Catering' | 'B2B'>('Hotel');
  horecaBusinessName = '';
  horecaContactPerson = '';
  horecaPhone = '';
  readonly horecaPaymentMethod = signal<'Bank Transfer' | 'UPI' | 'Cash'>('Bank Transfer');
  horecaNotes = '';
  readonly horecaWarehouse = signal<string>('Ooty');
  readonly horecaFulfilmentMode = signal<'Delivery' | 'Pickup'>('Delivery');
  horecaDeliveryDate = '';
  horecaDeliveryAddress = '';

  readonly horecaItems = signal<HorecaItem[]>([]);

  readonly horecaTotalAmount = computed(() => {
    return this.horecaItems().reduce((acc, item) => acc + item.amount, 0);
  });

  // Add Item Modal State (Image 2)
  readonly showAddHorecaItemModal = signal<boolean>(false);
  readonly productDropdownOpen = signal<boolean>(false);
  readonly gradeDropdownOpen = signal<boolean>(false);
  readonly addHorecaProduct = signal<string>('Tomato');
  readonly addHorecaGrade = signal<string>('Grade 1');
  readonly addHorecaQty = signal<number>(10);

  readonly horecaCatalogProducts = [
    { name: 'Tomato', unitPrice: 100 },
    { name: 'Carrot', unitPrice: 120 },
    { name: 'Cabbage', unitPrice: 60 },
    { name: 'Beans', unitPrice: 140 },
    { name: 'Radish', unitPrice: 45 },
  ];

  readonly showReviewOrderModal = signal<boolean>(false);
  readonly showOrderCreatedModal = signal<boolean>(false);
  createdOrderSummary = {
    orderId: 'SO-00851',
    status: 'Pending',
    business: '',
    mode: 'Delivery',
    warehouse: 'Ooty',
    itemsCount: 0,
    total: 0,
  };

  // =========================================================================
  // VIEW: ORDERS STATE & DATASET
  // =========================================================================
  readonly orderTab = signal<'All' | 'Purchase' | 'Sales'>('All');
  readonly ordersSearchQuery = signal<string>('');
  readonly orderStatusFilter = signal<string>('All Status');
  readonly orderDateRange = signal<string>('01 Oct 2026 - 31 Oct 2026');
  readonly orderDeliveryFilter = signal<string>('All');
  readonly orderWarehouseFilter = signal<string>('Coonoor Warehouse');
  readonly orderTypeFilter = signal<string>('All');
  readonly orderPage = signal<number>(1);
  readonly orderPageSize = signal<number>(12);
  readonly orderPages = computed(() => [1, 2, 3]);

    readonly allOrders = signal<DetailedOrder[]>([
    { id: 'PO-00251', type: 'Purchase', party: 'Ramesh Kumar', product: 'Tomato', grade: 'Grade 1', quantity: '250 kg', unitPrice: 55, total: 13750, orderDate: '12 Oct 2026, 10:15 AM', fulfilment: 'Warehouse Purchase', status: 'PO Created' },
    { id: 'PO-00252', type: 'Purchase', party: 'Kumar', product: 'Carrot', grade: 'Grade 2', quantity: '180 kg', unitPrice: 48, total: 8640, orderDate: '12 Oct 2026, 11:20 AM', fulfilment: 'Warehouse Purchase', status: 'Received' },
    { id: 'PO-00253', type: 'Purchase', party: 'Suresh Chakravarthi', product: 'Beans', grade: 'Grade 1', quantity: '300 kg', unitPrice: 65, total: 19500, orderDate: '13 Oct 2026, 09:05 AM', fulfilment: 'Warehouse Purchase', status: 'Completed' },
    { id: 'PO-00254', type: 'Purchase', party: 'Lakshmi', product: 'Onion', grade: 'Grade 2', quantity: '500 kg', unitPrice: 32, total: 16000, orderDate: '13 Oct 2026, 02:30 PM', fulfilment: 'Warehouse Purchase', status: 'Received' },
    { id: 'PO-00255', type: 'Purchase', party: 'Venkatesan', product: 'Potato', grade: 'Grade 1', quantity: '400 kg', unitPrice: 36, total: 14400, orderDate: '14 Oct 2026, 09:40 AM', fulfilment: 'Warehouse Purchase', status: 'Completed' },
    { id: 'SO-00841', type: 'Sales', party: 'Rajesh Kumar', product: 'Tomato', grade: 'Grade 1', quantity: '20 kg', unitPrice: 58, total: 1160, orderDate: '14 Oct 2026, 10:05 AM', fulfilment: 'Direct Pickup', status: 'New' },
    { id: 'SO-00842', type: 'Sales', party: 'Arun', product: 'Beans', grade: 'Grade 1', quantity: '15 kg', unitPrice: 66, total: 990, orderDate: '14 Oct 2026, 10:50 AM', fulfilment: 'Home Delivery', status: 'Pending Packing' },
    { id: 'SO-00843', type: 'Sales', party: 'Meena', product: 'Carrot', grade: 'Grade 2', quantity: '25 kg', unitPrice: 50, total: 1250, orderDate: '14 Oct 2026, 11:20 AM', fulfilment: 'Direct Pickup', status: 'Ready' },
    { id: 'SO-00844', type: 'Sales', party: 'Priya', product: 'Potato', grade: 'Grade 1', quantity: '30 kg', unitPrice: 38, total: 1140, orderDate: '14 Oct 2026, 12:40 PM', fulfilment: 'Home Delivery', status: 'Out for Delivery' },
    { id: 'SO-00845', type: 'Sales', party: 'Karthik', product: 'Onion', grade: 'Grade 2', quantity: '40 kg', unitPrice: 34, total: 1360, orderDate: '14 Oct 2026, 01:25 PM', fulfilment: 'Direct Pickup', status: 'Delivered' },
    { id: 'SO-00846', type: 'Sales', party: 'Divya', product: 'Cabbage', grade: 'Grade 1', quantity: '18 kg', unitPrice: 42, total: 756, orderDate: '14 Oct 2026, 03:10 PM', fulfilment: 'Home Delivery', status: 'Ready' },
    { id: 'SO-00847', type: 'Sales', party: 'Selvi', product: 'Tomato', grade: 'Grade 2', quantity: '25 kg', unitPrice: 52, total: 1300, orderDate: '14 Oct 2026, 03:45 PM', fulfilment: 'Home Delivery', status: 'Delivered' },
    { id: 'ORD-1024', type: 'Sales', party: 'Arun Kumar', product: 'Tomato & Carrot', grade: 'Grade 1', quantity: '5 kg', unitPrice: 110, total: 588, orderDate: '24 Sep, 10:32 AM', fulfilment: 'Direct Pickup', status: 'Ready' },
    { id: 'SO-00848', type: 'Sales', party: 'Ganesh', product: 'Beetroot', grade: 'Grade 1', quantity: '20 kg', unitPrice: 45, total: 900, orderDate: '14 Oct 2026, 04:15 PM', fulfilment: 'Direct Pickup', status: 'Pending Packing' },
    { id: 'SO-00849', type: 'Sales', party: 'Manikandan', product: 'Radish', grade: 'Grade 2', quantity: '35 kg', unitPrice: 28, total: 980, orderDate: '14 Oct 2026, 04:40 PM', fulfilment: 'Home Delivery', status: 'Out for Delivery' },
    { id: 'SO-00850', type: 'Sales', party: 'Anandhi', product: 'Cauliflower', grade: 'Grade 1', quantity: '15 kg', unitPrice: 55, total: 825, orderDate: '14 Oct 2026, 05:00 PM', fulfilment: 'Direct Pickup', status: 'Delivered' },
    { id: 'SO-00851', type: 'Sales', party: 'Saravanan', product: 'Peas', grade: 'Grade 1', quantity: '10 kg', unitPrice: 90, total: 900, orderDate: '15 Oct 2026, 08:30 AM', fulfilment: 'Home Delivery', status: 'New' },
    { id: 'SO-00852', type: 'Sales', party: 'Murugan', product: 'Garlic', grade: 'Grade 1', quantity: '8 kg', unitPrice: 120, total: 960, orderDate: '15 Oct 2026, 09:15 AM', fulfilment: 'Direct Pickup', status: 'Pending Packing' },
    { id: 'PO-00256', type: 'Purchase', party: 'Murugan', product: 'Cauliflower', grade: 'Grade 2', quantity: '150 kg', unitPrice: 42, total: 6300, orderDate: '15 Oct 2026, 09:45 AM', fulfilment: 'Warehouse Purchase', status: 'PO Created' },
    { id: 'PO-00257', type: 'Purchase', party: 'Annadurai', product: 'Cabbage', grade: 'Grade 1', quantity: '350 kg', unitPrice: 30, total: 10500, orderDate: '15 Oct 2026, 10:10 AM', fulfilment: 'Warehouse Purchase', status: 'Received' },
    { id: 'PO-00258', type: 'Purchase', party: 'Sivakumar', product: 'Beetroot', grade: 'Grade 1', quantity: '220 kg', unitPrice: 38, total: 8360, orderDate: '15 Oct 2026, 10:45 AM', fulfilment: 'Warehouse Purchase', status: 'Completed' },
    { id: 'PO-00259', type: 'Purchase', party: 'Velusamy', product: 'Ginger', grade: 'Grade 1', quantity: '100 kg', unitPrice: 95, total: 9500, orderDate: '15 Oct 2026, 11:30 AM', fulfilment: 'Warehouse Purchase', status: 'PO Created' },
    { id: 'PO-00260', type: 'Purchase', party: 'Vijayakumar', product: 'Garlic', grade: 'Grade 2', quantity: '80 kg', unitPrice: 105, total: 8400, orderDate: '15 Oct 2026, 12:00 PM', fulfilment: 'Warehouse Purchase', status: 'Received' },
    { id: 'SO-00853', type: 'Sales', party: 'Prakash', product: 'Beans', grade: 'Grade 2', quantity: '22 kg', unitPrice: 54, total: 1188, orderDate: '15 Oct 2026, 12:45 PM', fulfilment: 'Home Delivery', status: 'Delivered' },
  ]);

  readonly countPurchaseOrders = computed(() => 5);
  readonly countSalesOrders = computed(() => 7);
  readonly countPendingPacking = computed(() => 2);
  readonly countReady = computed(() => 2);
  readonly countDelivered = computed(() => 3);

  readonly filteredOrders = computed(() => {
    const tab = this.orderTab();
    const typeF = this.orderTypeFilter();
    const query = this.ordersSearchQuery().trim().toLowerCase();
    const status = this.orderStatusFilter();
    const delivery = this.orderDeliveryFilter();

    return this.allOrders().filter((o) => {
      const matchTab = tab === 'All' || o.type === tab;
      const matchType = typeF === 'All' || o.type === typeF;
      const matchStatus = status === 'All Status' || o.status === status;
      const matchDelivery = delivery === 'All' || o.fulfilment === delivery;
      const matchSearch =
        !query ||
        o.id.toLowerCase().includes(query) ||
        o.party.toLowerCase().includes(query) ||
        o.product.toLowerCase().includes(query) ||
        o.grade.toLowerCase().includes(query);

      return matchTab && matchType && matchStatus && matchDelivery && matchSearch;
    });
  });

  readonly orderTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredOrders().length / this.orderPageSize())));
  readonly orderTotalPagesArray = computed(() => {
    const total = this.orderTotalPages();
    const arr: number[] = [];
    for (let i = 1; i <= total; i++) arr.push(i);
    return arr;
  });

  readonly pagedOrders = computed(() => {
    const start = (this.orderPage() - 1) * this.orderPageSize();
    return this.filteredOrders().slice(start, start + this.orderPageSize());
  });

  readonly orderPageStartIndex = computed(() => this.filteredOrders().length === 0 ? 0 : (this.orderPage() - 1) * this.orderPageSize() + 1);
  readonly orderPageEndIndex = computed(() => Math.min(this.orderPage() * this.orderPageSize(), this.filteredOrders().length));
  readonly recentOrders = computed(() => this.allOrders());

  // Attention & Market Day Data
  readonly marketSearchQuery = signal<string>('');
  readonly marketProductFilter = signal<string>('All Products');
  readonly marketStatusFilter = signal<string>('All Payment Status');
  readonly marketPage = signal<number>(1);
  readonly marketPageSize = signal<number>(10);
  readonly marketPages = computed(() => {
    const total = this.marketTotalPages();
    const arr: number[] = [];
    for (let i = 1; i <= total; i++) arr.push(i);
    return arr;
  });

  readonly marketTransactions = signal<MarketTransaction[]>([
    { saleId: 'SALE-00321', product: 'Tomato', grade: 'Grade 1', quantity: 2, amount: 200, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 10:30 AM' },
    { saleId: 'SALE-00322', product: 'Carrot', grade: 'Grade 1', quantity: 5, amount: 450, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 10:28 AM' },
    { saleId: 'SALE-00323', product: 'Beans', grade: 'Grade 1', quantity: 3, amount: 270, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 10:25 AM' },
    { saleId: 'SALE-00324', product: 'Tomato', grade: 'Grade 1', quantity: 4, amount: 400, paymentStatus: 'Pending', paymentMode: 'UPI', date: '24 Sep 2026, 10:20 AM' },
    { saleId: 'SALE-00325', product: 'Carrot', grade: 'Grade 1', quantity: 6, amount: 540, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 10:18 AM' },
    { saleId: 'SALE-00326', product: 'Beans', grade: 'Grade 1', quantity: 2, amount: 180, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 10:15 AM' },
    { saleId: 'SALE-00327', product: 'Tomato', grade: 'Grade 1', quantity: 5, amount: 500, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 10:12 AM' },
    { saleId: 'SALE-00328', product: 'Carrot', grade: 'Grade 1', quantity: 3, amount: 270, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 10:10 AM' },
    { saleId: 'SALE-00329', product: 'Beans', grade: 'Grade 1', quantity: 4, amount: 360, paymentStatus: 'Pending', paymentMode: 'UPI', date: '24 Sep 2026, 10:08 AM' },
    { saleId: 'SALE-00330', product: 'Tomato', grade: 'Grade 1', quantity: 1, amount: 100, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 10:05 AM' },
    // Additional items to reach 42 transactions
    { saleId: 'SALE-00331', product: 'Carrot', grade: 'Grade 1', quantity: 4, amount: 360, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 10:02 AM' },
    { saleId: 'SALE-00332', product: 'Beans', grade: 'Grade 1', quantity: 5, amount: 450, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 10:00 AM' },
    { saleId: 'SALE-00333', product: 'Tomato', grade: 'Grade 1', quantity: 3, amount: 300, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 09:55 AM' },
    { saleId: 'SALE-00334', product: 'Carrot', grade: 'Grade 1', quantity: 2, amount: 180, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 09:50 AM' },
    { saleId: 'SALE-00335', product: 'Beans', grade: 'Grade 1', quantity: 1, amount: 90, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 09:45 AM' },
    { saleId: 'SALE-00336', product: 'Tomato', grade: 'Grade 1', quantity: 6, amount: 600, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 09:40 AM' },
    { saleId: 'SALE-00337', product: 'Carrot', grade: 'Grade 1', quantity: 4, amount: 360, paymentStatus: 'Pending', paymentMode: 'UPI', date: '24 Sep 2026, 09:35 AM' },
    { saleId: 'SALE-00338', product: 'Beans', grade: 'Grade 1', quantity: 3, amount: 270, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 09:30 AM' },
    { saleId: 'SALE-00339', product: 'Tomato', grade: 'Grade 1', quantity: 5, amount: 500, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 09:25 AM' },
    { saleId: 'SALE-00340', product: 'Carrot', grade: 'Grade 1', quantity: 2, amount: 180, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 09:20 AM' },
    { saleId: 'SALE-00341', product: 'Beans', grade: 'Grade 1', quantity: 4, amount: 360, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 09:15 AM' },
    { saleId: 'SALE-00342', product: 'Tomato', grade: 'Grade 1', quantity: 2, amount: 200, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 09:10 AM' },
    { saleId: 'SALE-00343', product: 'Carrot', grade: 'Grade 1', quantity: 5, amount: 450, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 09:05 AM' },
    { saleId: 'SALE-00344', product: 'Beans', grade: 'Grade 1', quantity: 3, amount: 270, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 09:00 AM' },
    { saleId: 'SALE-00345', product: 'Tomato', grade: 'Grade 1', quantity: 4, amount: 400, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 08:55 AM' },
    { saleId: 'SALE-00346', product: 'Carrot', grade: 'Grade 1', quantity: 1, amount: 90, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 08:50 AM' },
    { saleId: 'SALE-00347', product: 'Beans', grade: 'Grade 1', quantity: 2, amount: 180, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 08:45 AM' },
    { saleId: 'SALE-00348', product: 'Tomato', grade: 'Grade 1', quantity: 3, amount: 300, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 08:40 AM' },
    { saleId: 'SALE-00349', product: 'Carrot', grade: 'Grade 1', quantity: 6, amount: 540, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 08:35 AM' },
    { saleId: 'SALE-00350', product: 'Beans', grade: 'Grade 1', quantity: 5, amount: 450, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 08:30 AM' },
    { saleId: 'SALE-00351', product: 'Tomato', grade: 'Grade 1', quantity: 2, amount: 200, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 08:25 AM' },
    { saleId: 'SALE-00352', product: 'Carrot', grade: 'Grade 1', quantity: 4, amount: 360, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 08:20 AM' },
    { saleId: 'SALE-00353', product: 'Beans', grade: 'Grade 1', quantity: 3, amount: 270, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 08:15 AM' },
    { saleId: 'SALE-00354', product: 'Tomato', grade: 'Grade 1', quantity: 5, amount: 500, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 08:10 AM' },
    { saleId: 'SALE-00355', product: 'Carrot', grade: 'Grade 1', quantity: 2, amount: 180, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 08:05 AM' },
    { saleId: 'SALE-00356', product: 'Beans', grade: 'Grade 1', quantity: 4, amount: 360, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 08:00 AM' },
    { saleId: 'SALE-00357', product: 'Tomato', grade: 'Grade 1', quantity: 3, amount: 300, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 07:55 AM' },
    { saleId: 'SALE-00358', product: 'Carrot', grade: 'Grade 1', quantity: 5, amount: 450, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 07:50 AM' },
    { saleId: 'SALE-00359', product: 'Beans', grade: 'Grade 1', quantity: 2, amount: 180, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 07:45 AM' },
    { saleId: 'SALE-00360', product: 'Tomato', grade: 'Grade 1', quantity: 4, amount: 400, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 07:40 AM' },
    { saleId: 'SALE-00361', product: 'Carrot', grade: 'Grade 1', quantity: 1, amount: 90, paymentStatus: 'Paid', paymentMode: 'Cash', date: '24 Sep 2026, 07:35 AM' },
    { saleId: 'SALE-00362', product: 'Beans', grade: 'Grade 1', quantity: 3, amount: 270, paymentStatus: 'Paid', paymentMode: 'UPI', date: '24 Sep 2026, 07:30 AM' },
  ]);

  readonly filteredMarketTransactions = computed(() => {
    const q = this.marketSearchQuery().toLowerCase().trim();
    const prod = this.marketProductFilter();
    const status = this.marketStatusFilter();

    return this.marketTransactions().filter((t) => {
      const matchQ = !q || t.saleId.toLowerCase().includes(q) || t.product.toLowerCase().includes(q);
      const matchProd = prod === 'All Products' || t.product === prod;
      const matchStatus = status === 'All Payment Status' || t.paymentStatus === status;
      return matchQ && matchProd && matchStatus;
    });
  });

  readonly pagedMarketTransactions = computed(() => {
    const page = this.marketPage();
    const size = this.marketPageSize();
    const start = (page - 1) * size;
    return this.filteredMarketTransactions().slice(start, start + size);
  });

  readonly marketPageStartIndex = computed(() => {
    return this.filteredMarketTransactions().length === 0 ? 0 : (this.marketPage() - 1) * this.marketPageSize() + 1;
  });

  readonly marketPageEndIndex = computed(() => {
    return Math.min(this.marketPage() * this.marketPageSize(), this.filteredMarketTransactions().length);
  });

  openNewMarketSale(): void {
    this.newSaleChannel.set('Live Market');
    this.navigateTo('new_sale');
  }

  scrollToMarketTransactions(): void {
    const el = document.getElementById('market-transactions-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth' });
    }
    this.showToast('Showing sales history.');
  }

  showPreviousMarketDays(): void {
    this.showPreviousMarketDaysModal.set(true);
  }

  setMarketPage(p: number): void {
    if (p >= 1 && p <= this.marketTotalPages()) {
      this.marketPage.set(p);
    }
  }

  viewMarketTransaction(tx: MarketTransaction): void {
    this.navigateTo('sale_detail', { id: tx.saleId });
  }

    readonly attentionList = signal<AttentionItem[]>([
    { id: 'att-1', title: 'Payment Pending', subtitle: '2 sales awaiting payment', icon: 'receipt', count: 2, type: 'payment_pending', details: ['SO-00842 - UPI pending', 'SALE-00323 - Credit pending'] },
    { id: 'att-2', title: 'Stock Issue', subtitle: '1 sale affected', icon: 'box', count: 1, type: 'stock_issue', details: ['SO-00843 - Only 20 kg allocated in Coonoor bay 3'] },
    { id: 'att-3', title: 'Failed Sale', subtitle: '1 payment failure', icon: 'alert-triangle', count: 1, type: 'failed_sale', details: ['TXN-98421: Bank timeout on QR payment'] },
    { id: 'att-4', title: 'Invoice Issue', subtitle: '1 invoice needs review', icon: 'file-text', count: 1, type: 'invoice_issue', details: ['INV-2026-1042: GSTIN mismatch'] },
  ]);

  readonly marketProducts = signal<MarketProduct[]>([
    { name: 'Tomato', grade: 'Grade 1', openingStock: 150, qtySold: 30, remainingStock: 120, pricePerKg: 58, status: 'In Stock' },
    { name: 'Carrot', grade: 'Grade 2', openingStock: 100, qtySold: 20, remainingStock: 80, pricePerKg: 48, status: 'In Stock' },
    { name: 'Beans', grade: 'Grade 1', openingStock: 80, qtySold: 20, remainingStock: 60, pricePerKg: 66, status: 'In Stock' },
  ]);

  readonly fromDashboard = signal(false);
  readonly previousView = signal<PurchaseSalesView | null>(null);
  readonly activeOrderId = signal<string>('ORD-1024');
  readonly showOrderAssignment = signal<boolean>(false);
  readonly orderAssignedWarehouse = signal<string | null>(null);
  readonly orderStockChecked = signal<boolean>(false);
  readonly orderCancelled = signal<boolean>(false);
  readonly showCheckStockModal = signal<boolean>(false);
  readonly showReportIssueModal = signal<boolean>(false);
  readonly showCancelOrderModal = signal<boolean>(false);
  reportIssueCategory = 'Stock Shortage';
  readonly reportIssueSeverity = signal<string>('Medium');
  reportIssueNotes = '';
  cancelOrderReason = 'Customer requested cancellation';
  cancelOrderNotes = '';

  ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      this.fromDashboard.set(params['from'] === 'dashboard');
      const view = params['view'];
      const paramId = typeof params['id'] === 'string' && params['id'].trim() ? params['id'].trim() : null;
      if (view === 'new_sale') this.currentView.set('new_sale');
      else if (view === 'select_products') this.currentView.set('select_products');
      else if (view === 'payment') this.currentView.set('payment');
      else if (view === 'horeca_b2b') this.currentView.set('horeca_b2b');
      else if (view === 'orders') {
        this.currentView.set('orders');
        const tab = params['tab'];
        if (tab === 'Purchase' || tab === 'Sales' || tab === 'All') {
          this.selectOrdersKpiTab(tab);
        }
      }
      else if (view === 'market_day_sales') this.currentView.set('market_day_sales');
      else if (view === 'invoices' || view === 'invoice_detail') this.currentView.set('invoice_detail');
      else if (view === 'sale_detail') this.currentView.set('sale_detail');
      else if (view === 'po_detail') this.currentView.set('po_detail');
      else if (view === 'gr_detail') this.currentView.set('gr_detail');
      else if (view === 'order_detail') {
        this.currentView.set('order_detail');
        const targetId = paramId ?? 'ORD-1024';
        if (this.activeOrderId() !== targetId) {
          this.activeOrderId.set(targetId);
          this.orderAssignedWarehouse.set(null);
          this.orderStockChecked.set(false);
          this.orderCancelled.set(false);
        }
        this.showOrderAssignment.set(params['assign'] === '1');
      }
      else this.currentView.set('dashboard');
    });
  }

  goBackFromSubView(): void {
    if (this.fromDashboard()) {
      void this.router.navigate(['/dashboard']);
      return;
    }
    this.navigateTo('dashboard');
  }

  goBackFromPayment(): void {
    if (this.previousView() === 'new_sale') {
      this.navigateTo('new_sale');
      return;
    }
    this.navigateTo('select_products');
  }

  goBackFromInvoice(): void {
    const prev = this.previousView();
    if (prev === 'sale_detail') {
      this.navigateTo('sale_detail');
      return;
    }
    if (prev === 'orders') {
      this.navigateTo('orders');
      return;
    }
    this.navigateTo('dashboard');
  }

  goBackFromOrderDetail(): void {
    if (this.previousView() === 'dashboard') {
      this.navigateTo('dashboard');
      return;
    }
    this.navigateTo('orders');
  }

  readonly activeAttentionModal = signal<AttentionItem | null>(null);
  readonly showPreviousMarketDaysModal = signal<boolean>(false);
  readonly previousMarketDays = signal([
    { date: '21 Sep 2026', transactions: 38, qtySold: '164 KG', sales: '₹6,940' },
    { date: '17 Sep 2026', transactions: 45, qtySold: '202 KG', sales: '₹8,310' },
    { date: '14 Sep 2026', transactions: 31, qtySold: '140 KG', sales: '₹5,820' },
  ]);

  readonly marketTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredMarketTransactions().length / Math.max(1, this.marketPageSize())))
  );

  navigateTo(view: PurchaseSalesView, params?: Record<string, unknown>): void {
    if (this.currentView() !== view) {
      this.previousView.set(this.currentView());
    }
    if (view === 'order_detail') {
      const targetId = typeof params?.['id'] === 'string' ? params['id'] : 'ORD-1024';
      this.activeOrderId.set(targetId);
      this.showOrderAssignment.set(params?.['assign'] === '1');
      this.orderAssignedWarehouse.set(null);
      this.orderStockChecked.set(false);
      this.orderCancelled.set(false);
    }
    this.currentView.set(view);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: view === 'dashboard' ? {} : { view, ...(params || {}) },
      queryParamsHandling: '',
    });
  }

  openAllOrdersFromDashboard(): void {
    this.orderTab.set('All');
    this.orderTypeFilter.set('All');
    this.orderStatusFilter.set('All Status');
    this.orderPage.set(1);
    this.navigateTo('orders');
  }

  openSalesOrdersFromDashboard(): void {
    this.orderTab.set('Sales');
    this.orderTypeFilter.set('Sales');
    this.orderStatusFilter.set('All Status');
    this.orderPage.set(1);
    this.navigateTo('orders');
  }

  selectOrdersKpiTab(tab: 'All' | 'Purchase' | 'Sales'): void {
    this.orderTab.set(tab);
    this.orderTypeFilter.set(tab);
    this.orderStatusFilter.set('All Status');
    this.orderPage.set(1);
  }

  selectOrdersKpiStatus(status: string): void {
    if (this.orderStatusFilter() === status) {
      this.orderStatusFilter.set('All Status');
    } else {
      this.orderTab.set('All');
      this.orderTypeFilter.set('All');
      this.orderStatusFilter.set(status);
    }
    this.orderPage.set(1);
  }

  getAttentionIcon(type: AttentionItem['type']): string {
    if (type === 'payment_pending') return 'payments';
    if (type === 'stock_issue') return 'inventory_2';
    if (type === 'failed_sale') return 'credit_card_off';
    return 'description';
  }

  showToast(message: string): void {
    this.toastMessage.set(message);
    setTimeout(() => this.toastMessage.set(null), 3500);
  }

  // Catalog Methods
  resetCatalogFilters(): void {
    this.catalogSearchQuery.set('');
    this.catalogCropTypeFilter.set('All Crops');
    this.catalogGradeFilter.set('All Grades');
    this.catalogAvailabilityFilter.set('All');
    this.catalogActiveTab.set('All');
  }

  updateCatalogQty(product: CatalogProduct, delta: number): void {
    this.catalogProducts.update((list) =>
      list.map((p) => {
        if (p.id === product.id) {
          const next = Math.max(1, p.selectedQty + delta);
          return { ...p, selectedQty: next };
        }
        return p;
      })
    );
  }

  addCatalogProduct(product: CatalogProduct): void {
    this.catalogProducts.update((list) =>
      list.map((p) => (p.id === product.id ? { ...p, isAdded: true } : p))
    );
    this.showToast(`Added ${product.name} (${product.grade}) to sale.`);
  }

  removeProductFromSale(product: CatalogProduct): void {
    this.catalogProducts.update((list) =>
      list.map((p) => (p.id === product.id ? { ...p, isAdded: false } : p))
    );
  }

  clearSelectedProducts(): void {
    this.catalogProducts.update((list) => list.map((p) => ({ ...p, isAdded: false })));
  }

  // Payment Confirmation
  onConfirmPaymentClick(): void {
    const method = this.selectedPayMethod();
    if (method === 'UPI') {
      this.showUpiModal.set(true);
    } else if (method === 'Card') {
      this.showCardModal.set(true);
    } else if (method === 'Wallet') {
      this.completeWalletPayment();
    } else {
      this.completeCashPayment();
    }
  }

  completeCashPayment(): void {
    this.showToast(`Payment of ₹${this.paymentDueAmount()} collected in cash. Change: ₹${this.calculatedChange()}`);
    this.showSaleConfirmationModal.set(true);
  }

  completeWalletPayment(): void {
    this.showToast(`Wallet payment of ₹${this.paymentDueAmount()} collected successfully.`);
    this.showSaleConfirmationModal.set(true);
  }

  completeUpiPayment(): void {
    this.showUpiModal.set(false);
    this.showToast(`UPI payment of ₹${this.paymentDueAmount()} received successfully via tohfa.pay@upi.`);
    this.showSaleConfirmationModal.set(true);
  }

  completeCardPayment(): void {
    this.showCardModal.set(false);
    this.showToast(`Card payment of ₹${this.paymentDueAmount()} approved by POS terminal.`);
    this.showSaleConfirmationModal.set(true);
  }

  // HORECA & New Sale channel helpers
  openHorecaFromSale(type: 'Hotel' | 'B2B'): void {
    this.horecaBusinessType.set(type);
    this.navigateTo('horeca_b2b');
  }

  onSelectExistingBusiness(val: string): void {
    this.horecaBusinessPrefill.set(val);
    if (!val) return;
    this.horecaBusinessName = val;
    if (val === 'Hilltop Resort & Restaurant') {
      this.horecaBusinessType.set('Hotel');
      this.horecaContactPerson = 'Rajesh Kumar';
      this.horecaPhone = '9842155670';
      this.horecaDeliveryAddress = 'Hilltop Estate Road, Near Viewpoint, Ooty';
    } else if (val === 'Hotel Nilgiri Heritage') {
      this.horecaBusinessType.set('Hotel');
      this.horecaContactPerson = 'Suresh Babu';
      this.horecaPhone = '9842211234';
      this.horecaDeliveryAddress = 'Commercial Road, Ooty';
    } else if (val === 'Green Valley Catering') {
      this.horecaBusinessType.set('Catering');
      this.horecaContactPerson = 'Anand';
      this.horecaPhone = '9843044556';
      this.horecaDeliveryAddress = 'Sims Park Road, Coonoor';
    } else if (val === 'Ooty Fresh Mart') {
      this.horecaBusinessType.set('B2B');
      this.horecaContactPerson = 'Karthik';
      this.horecaPhone = '9843177889';
      this.horecaDeliveryAddress = 'Charring Cross, Ooty';
    }
  }

  getHorecaModalUnitPrice(): number {
    const found = this.horecaCatalogProducts.find((p) => p.name === this.addHorecaProduct());
    const base = found ? found.unitPrice : 100;
    if (this.addHorecaGrade() === 'Grade 2') return Math.max(20, base - 20);
    if (this.addHorecaGrade() === 'Grade 3') return Math.max(15, base - 35);
    return base;
  }

  selectHorecaModalProduct(name: string): void {
    this.addHorecaProduct.set(name);
    this.productDropdownOpen.set(false);
  }

  adjustHorecaModalQty(delta: number): void {
    this.addHorecaQty.update((q) => Math.max(1, q + delta));
  }

  confirmAddHorecaItem(): void {
    const unitPrice = this.getHorecaModalUnitPrice();
    const qty = this.addHorecaQty();
    const product = this.addHorecaProduct();
    const grade = this.addHorecaGrade();

    this.horecaItems.update((items) => [
      ...items,
      {
        id: `it-${Date.now()}-${items.length + 1}`,
        sNo: items.length + 1,
        product,
        grade,
        quantity: qty,
        unitPrice,
        amount: unitPrice * qty,
      },
    ]);
    this.showAddHorecaItemModal.set(false);
    this.showToast(`Added ${qty} KG of ${product} (${grade}).`);
  }

  removeHorecaItem(id: string): void {
    this.horecaItems.update((items) =>
      items.filter((i) => i.id !== id).map((item, idx) => ({ ...item, sNo: idx + 1 }))
    );
  }

  openReviewOrderModal(): void {
    this.showReviewOrderModal.set(true);
  }

  placeHorecaOrder(): void {
    const items = this.horecaItems();
    const total = this.horecaTotalAmount();
    const newId = `SO-00${851 + this.allOrders().length}`;
    const business = this.horecaBusinessName.trim() || this.horecaBusinessType();

    this.createdOrderSummary = {
      orderId: newId,
      status: 'Pending',
      business,
      mode: this.horecaFulfilmentMode(),
      warehouse: this.horecaWarehouse(),
      itemsCount: items.length,
      total,
    };

    const first = items[0];
    if (first) {
      const totalQty = items.reduce((acc, i) => acc + i.quantity, 0);
      this.allOrders.update((orders) => [
        {
          id: newId,
          type: 'Sales',
          party: business,
          product: items.length > 1 ? `${first.product} +${items.length - 1}` : first.product,
          grade: first.grade,
          quantity: `${totalQty} kg`,
          unitPrice: first.unitPrice,
          total,
          orderDate: 'Just now',
          fulfilment: this.horecaFulfilmentMode() === 'Delivery' ? 'Home Delivery' : 'Direct Pickup',
          status: 'New',
        },
        ...orders,
      ]);
    }

    this.showReviewOrderModal.set(false);
    this.showOrderCreatedModal.set(true);
  }

  viewCreatedOrder(): void {
    this.showOrderCreatedModal.set(false);
    this.navigateTo('order_detail', { id: this.createdOrderSummary.orderId });
  }

  createAnotherHorecaOrder(): void {
    this.showOrderCreatedModal.set(false);
    this.horecaBusinessPrefill.set('');
    this.horecaBusinessName = '';
    this.horecaContactPerson = '';
    this.horecaPhone = '';
    this.horecaDeliveryDate = '';
    this.horecaDeliveryAddress = '';
    this.horecaNotes = '';
    this.horecaItems.set([]);
  }

  // Status and helpers
  getStatusBadgeClass(status: string): string {
    return status === 'Completed' || status === 'Delivered' ? 'status-completed' : 'status-received';
  }

  applyOrderFilters(): void {
    this.orderPage.set(1);
    this.showToast('Order filters applied.');
  }

  resetOrderFilters(): void {
    this.orderTab.set('All');
    this.ordersSearchQuery.set('');
    this.orderTypeFilter.set('All');
    this.orderStatusFilter.set('All Status');
    this.orderDeliveryFilter.set('All');
    this.orderWarehouseFilter.set('Coonoor Warehouse');
    this.orderPage.set(1);
    this.showToast('Filters reset to default.');
  }

  setOrderPage(p: number): void {
    if (p >= 1 && p <= 3) {
      this.orderPage.set(p);
    }
  }

  openAddHorecaItemModal(): void {
    this.productDropdownOpen.set(true);
    this.gradeDropdownOpen.set(false);
    this.addHorecaQty.set(10);
    this.showAddHorecaItemModal.set(true);
  }

  getDetailedStatusClass(status: string): string {
    if (status === 'Completed' || status === 'Delivered') return 'status-completed';
    if (status === 'PO Created') return 'status-po-created';
    if (status === 'Received') return 'status-received';
    if (status === 'New') return 'status-new';
    if (status === 'Pending Packing') return 'status-pending-packing';
    if (status === 'Ready') return 'status-ready';
    if (status === 'Out for Delivery') return 'status-out-delivery';
    if (status === 'Cancelled') return 'status-cancelled';
    return 'status-received';
  }

  _old_getDetailedStatusClass(status: string): string {
    if (status === 'Completed' || status === 'Delivered') return 'status-completed';
    if (status === 'PO Created' || status === 'Ready') return 'status-po-created';
    if (status === 'Pending Packing' || status === 'Out for Delivery') return 'status-pending-packing';
    return 'status-received';
  }

  openDefaultAttentionModal(): void {
    this.activeAttentionModal.set(this.attentionList()[0] ?? null);
  }

  openAttentionModal(item: AttentionItem): void {
    this.activeAttentionModal.set(item);
  }

  assignedWarehouse = 'Ooty';

  readonly activeOrderDetail = computed(() => {
    const id = this.activeOrderId();
    const matched = this.allOrders().find((o) => o.id === id);
    if (!matched || id === 'ORD-1024') {
      return {
        id: 'ORD-1024',
        orderDate: '24 Sep, 10:32 AM',
        status: 'Confirmed',
        customer: 'Arun Kumar',
        fulfilment: 'Warehouse Pickup',
        items: [
          { product: 'Tomato', grade: 'Grade 1', qty: '2 KG', unitPrice: 100, amount: 200 },
          { product: 'Carrot', grade: 'Grade 1', qty: '3 KG', unitPrice: 120, amount: 360 },
        ],
        subtotal: 560,
        gst: 28,
        total: 588,
      };
    }
    const subtotal = Math.round(matched.total / 1.05);
    const gst = Math.max(0, matched.total - subtotal);
    return {
      id: matched.id,
      orderDate: matched.orderDate,
      status: matched.status,
      customer: matched.party,
      fulfilment: matched.fulfilment,
      items: [
        {
          product: matched.product,
          grade: matched.grade,
          qty: matched.quantity.toUpperCase(),
          unitPrice: matched.unitPrice,
          amount: subtotal,
        },
      ],
      subtotal,
      gst,
      total: matched.total,
    };
  });

  readonly orderStockCheckRows = computed(() =>
    this.activeOrderDetail().items.map((item, idx) => {
      const qtyNum = parseInt(item.qty, 10) || 2;
      const availableKg = qtyNum * 18 + idx * 14;
      return {
        product: item.product,
        grade: item.grade,
        required: item.qty,
        available: `${availableKg} KG`,
      };
    })
  );

  orderWarehouseLabel(): string {
    return this.orderAssignedWarehouse() ?? 'Coonoor';
  }

  assignOrderWarehouse(): void {
    this.orderAssignedWarehouse.set(this.assignedWarehouse);
    this.showToast(`Order ${this.activeOrderDetail().id} assigned to ${this.assignedWarehouse} Warehouse successfully.`);
  }

  openCheckStockModal(): void {
    this.showCheckStockModal.set(true);
  }

  confirmStockChecked(): void {
    this.orderStockChecked.set(true);
    this.showCheckStockModal.set(false);
    this.showToast(`Stock verified for ${this.activeOrderDetail().id} at ${this.orderWarehouseLabel()} Warehouse.`);
  }

  openReportIssueModal(): void {
    this.reportIssueCategory = 'Stock Shortage';
    this.reportIssueSeverity.set('Medium');
    this.reportIssueNotes = '';
    this.showReportIssueModal.set(true);
  }

  submitOrderIssue(): void {
    const desc = this.reportIssueNotes.trim();
    if (!desc) {
      this.showToast('Please enter an issue description before submitting.');
      return;
    }
    const orderId = this.activeOrderDetail().id;
    this.attentionList.update((list) => [
      {
        id: `att-${Date.now()}`,
        title: `${this.reportIssueCategory} (${this.reportIssueSeverity()})`,
        subtitle: `${orderId} • ${this.activeOrderDetail().customer}`,
        icon: 'alert-triangle',
        count: 1,
        type: 'stock_issue',
        details: [`${orderId}: ${desc}`],
      },
      ...list,
    ]);
    this.showReportIssueModal.set(false);
    this.showToast(`Issue reported for ${orderId} (${this.reportIssueCategory}).`);
  }

  openCancelOrderModal(): void {
    if (this.orderCancelled()) return;
    this.cancelOrderReason = 'Customer requested cancellation';
    this.cancelOrderNotes = '';
    this.showCancelOrderModal.set(true);
  }

  confirmCancelOrder(): void {
    const orderId = this.activeOrderDetail().id;
    this.orderCancelled.set(true);
    this.showCancelOrderModal.set(false);
    this.allOrders.update((orders) =>
      orders.map((o) => (o.id === orderId ? { ...o, status: 'Cancelled' } : o))
    );
    this.showToast(`Order ${orderId} cancelled (${this.cancelOrderReason}).`);
  }

  openOrderDetail(order: DetailedOrder): void {
    if (order.id === 'ORD-1024') {
      this.navigateTo('order_detail', { id: order.id });
    } else if (order.id === 'SALE-00251') {
      this.navigateTo('sale_detail', { id: order.id });
    } else if (order.type === 'Sales' || order.id.startsWith('SO-') || order.id.startsWith('ORD-')) {
      this.navigateTo('order_detail', { id: order.id });
    } else {
      this.navigateTo('po_detail', { id: order.id });
    }
  }

  openManageOrder(order: DetailedOrder): void {
    if (order.type === 'Sales' || order.id.startsWith('SO-') || order.id.startsWith('ORD-')) {
      this.navigateTo('order_detail', { id: order.id });
    } else {
      this.navigateTo('po_detail', { id: order.id });
    }
  }

  openGenerateInvoiceModal(): void {
    this.navigateTo('invoice_detail');
  }

  openBillingInvoicesModal(): void {
    void this.router.navigate(['/payouts'], { queryParams: { tab: 'invoices' } });
  }
}
