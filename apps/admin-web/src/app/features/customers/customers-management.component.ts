import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, type OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TohfaActionCardComponent } from '../../shared/tohfa-action-card.component';
import { TohfaKpiCardComponent } from '../../shared/tohfa-kpi-card.component';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';
import { DisputesMediationComponent } from './disputes-mediation.component';

export type CustomersView =
  | 'dashboard'
  | 'customer_list'
  | 'customer_details'
  | 'purchase_history'
  | 'gst_business'
  | 'gst_detail'
  | 'add_customer'
  | 'disputes';

export interface CustomerRecord {
  id: string;
  name: string;
  type: 'Individual' | 'Business' | 'HORECA' | 'B2B' | 'B2B / HORECA' | 'Retailer';
  mobile: string;
  regDate: string;
  status: 'Active' | 'Pending Verification' | 'Blocked' | 'Inactive';
  gstStatus: 'GST Recorded' | 'GST Missing' | 'Not Applicable';
  warehouse: 'Ooty' | 'Coonoor' | 'Kotagiri';
  totalOrders: number;
  lastPurchase: string;
}

export interface GstBusinessRecord {
  id: string;
  businessName: string;
  shortName: string;
  customerType: 'B2B' | 'Supplier' | 'HORECA' | 'Distributor' | 'Retailer';
  gstin: string;
  billingAddress: string;
  gstStatus: 'Recorded' | 'Missing';
  billingStatus: 'Active' | 'Incomplete';
  lastUpdated: string;
  businessType: string;
  contactPerson: string;
  businessPhone: string;
  businessEmail: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pinCode: string;
  country: string;
}

@Component({
  selector: 'tohfa-customers-management',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    TohfaKpiCardComponent,
    TohfaActionCardComponent,
    TohfaSectionCardComponent,
    DisputesMediationComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="customers-container">
      <!-- TOAST -->
      <div *ngIf="toastMessage()" class="toast-popup" (click)="toastMessage.set(null)">
        <span class="material-symbols-outlined" aria-hidden="true">check_circle</span>
        <span>{{ toastMessage() }}</span>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 1: CUSTOMERS MANAGEMENT DASHBOARD (IMAGE 1)                    -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'dashboard'" class="view-content fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            </div>
            <div>
              <h1 class="page-title">Customers Management</h1>
            </div>
          </div>
          <div class="header-right">
            <button
              type="button"
              class="btn-back-outline"
              *ngIf="fromDashboard()"
              (click)="backToDashboard()"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dashboard</span>
            </button>
            <button type="button" class="btn-primary-orange" (click)="navigateTo('add_customer')">
              <span class="material-symbols-outlined" aria-hidden="true">add</span>
              <span>Add Customer</span>
            </button>
          </div>
        </header>

        <!-- TOP GRID: 6 KPI CARDS (3x2) + NEW REGISTRATIONS CHART -->
        <div class="dash-top-row">
          <div class="dash-kpi-grid-3x2">
            <tohfa-kpi-card
              label="Total Customers"
              value="18"
              icon="groups"
              tone="amber"
              layout="horizontal"
              [clickable]="true"
              (cardClick)="navigateTo('customer_list')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="New Registrations"
              value="2"
              icon="person_add"
              tone="ok"
              layout="horizontal"
              [clickable]="true"
              (cardClick)="navigateTo('customer_list')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Individuals"
              value="11"
              icon="storefront"
              tone="info"
              layout="horizontal"
              [clickable]="true"
              (cardClick)="openFilteredCustomerList('Individual')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Outlets (B2B/HORECA)"
              value="7"
              icon="apartment"
              tone="purple"
              layout="horizontal"
              [clickable]="true"
              (cardClick)="openFilteredCustomerList('B2B / HORECA')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Closed Orders"
              value="24"
              icon="receipt_long"
              tone="amber"
              layout="horizontal"
              [clickable]="true"
              (cardClick)="navigateTo('customer_list')"
            ></tohfa-kpi-card>

            <tohfa-kpi-card
              label="Blocked (Due to Pending)"
              value="2"
              icon="warning"
              tone="err"
              layout="horizontal"
              [clickable]="true"
              (cardClick)="openFilteredStatusList('Blocked')"
            ></tohfa-kpi-card>
          </div>

          <div class="tohfa-card reg-period-card">
            <h3 class="reg-card-title">New registrations this period</h3>
            <div class="reg-bars-list">
              <div class="reg-bar-row">
                <span class="reg-week-lbl">Week of 7</span>
                <div class="reg-bar-track">
                  <div class="reg-bar-fill" style="width: 68%;"></div>
                </div>
                <span class="reg-week-val">1</span>
              </div>
              <div class="reg-bar-row">
                <span class="reg-week-lbl">Week of 14</span>
                <div class="reg-bar-track">
                  <div class="reg-bar-fill" style="width: 96%;"></div>
                </div>
                <span class="reg-week-val">1</span>
              </div>
            </div>
            <div class="reg-period-foot">
              <span>Selected period total</span>
              <strong>2 registrations</strong>
            </div>
          </div>
        </div>

        <!-- QUICK ACTIONS CARD -->
        <div class="tohfa-card dash-qa-container">
          <h3 class="section-heading-sm">Quick Actions</h3>
          <div class="dash-qa-grid-3">
            <tohfa-action-card
              label="Customer List"
              icon="groups"
              layout="inline"
              (actionClick)="navigateTo('customer_list')"
            ></tohfa-action-card>

            <tohfa-action-card
              label="GST & Business"
              icon="apartment"
              layout="inline"
              (actionClick)="navigateTo('gst_business')"
            ></tohfa-action-card>

            <tohfa-action-card
              label="Disputes & Mediation"
              icon="gavel"
              layout="inline"
              (actionClick)="navigateTo('disputes')"
            ></tohfa-action-card>
          </div>
        </div>

        <!-- RECENT CUSTOMERS TABLE CARD -->
        <div class="tohfa-card table-card-container">
          <div class="card-head-flex">
            <h3 class="section-heading-sm" style="margin: 0;">Recent Customers</h3>
            <button type="button" class="link-view-all" (click)="navigateTo('customer_list')">
              <span>View All</span>
              <span class="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
            </button>
          </div>

          <div class="table-responsive">
            <table class="cust-table cust-table-peach-head">
              <thead>
                <tr>
                  <th style="width: 44px;">#</th>
                  <th>CUSTOMER ID</th>
                  <th>CUSTOMER NAME</th>
                  <th>TYPE</th>
                  <th>MOBILE</th>
                  <th>REG. DATE</th>
                  <th>STATUS</th>
                  <th class="text-right">ACTION</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let c of recentCustomers(); let i = index" class="clickable-row" (click)="openCustomerProfile(c)">
                  <td class="cell-muted">{{ i + 1 }}</td>
                  <td class="cell-id">{{ c.id }}</td>
                  <td>
                    <div class="cust-name-cell">
                      <span class="material-symbols-outlined row-user-ico" aria-hidden="true">person_outline</span>
                      <span class="cell-bold">{{ c.name }}</span>
                    </div>
                  </td>
                  <td>
                    <span class="type-badge" [ngClass]="getCustomerTypeClass(c.type)">{{ c.type }}</span>
                  </td>
                  <td>{{ c.mobile }}</td>
                  <td class="cell-muted">{{ c.regDate }}</td>
                  <td>
                    <span class="status-pill" [ngClass]="getCustomerStatusClass(c.status)">{{ c.status }}</span>
                  </td>
                  <td class="text-right" (click)="$event.stopPropagation()">
                    <div class="row-actions-inline">
                      <button type="button" class="ico-btn-plain" title="View customer" (click)="openCustomerProfile(c)">
                        <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      </button>
                      <button type="button" class="ico-btn-plain" title="More options" (click)="openCustomerProfile(c)">
                        <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 2: CUSTOMER LIST / DETAILS / PURCHASE HISTORY (IMAGE 2)        -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'customer_list' || currentView() === 'customer_details' || currentView() === 'purchase_history'" class="view-content fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">groups</span>
            </div>
            <div>
              <h1 class="page-title">Customer Management</h1>
              <p class="page-subtitle">Manage and view all registered customers, their details, status and purchase activity.</p>
            </div>
          </div>
          <div class="header-right">
            <button type="button" class="btn-back-outline" (click)="navigateTo('dashboard')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back to Dashboard</span>
            </button>
            <button type="button" class="btn-primary-orange" (click)="navigateTo('add_customer')">
              <span class="material-symbols-outlined" aria-hidden="true">add</span>
              <span>Add Customer</span>
            </button>
          </div>
        </header>

        <!-- TABS ROW -->
        <div class="tabs-pill-bar">
          <button
            type="button"
            class="tab-pill-btn"
            [class.active]="currentView() === 'customer_list'"
            (click)="navigateTo('customer_list')"
          >
            Customer List
          </button>
          <button
            type="button"
            class="tab-pill-btn"
            [class.active]="currentView() === 'customer_details'"
            (click)="navigateTo('customer_details')"
          >
            Customer Details
          </button>
          <button
            type="button"
            class="tab-pill-btn"
            [class.active]="currentView() === 'purchase_history'"
            (click)="navigateTo('purchase_history')"
          >
            Purchase History
          </button>
        </div>

        <!-- SUB-VIEW A: CUSTOMER LIST -->
        <ng-container *ngIf="currentView() === 'customer_list'">
          <div class="filter-bar-inline-card">
            <div class="filter-search-col">
              <span class="material-symbols-outlined search-ico" aria-hidden="true">search</span>
              <input
                type="text"
                class="filter-input"
                placeholder="Search by Customer ID, Name, Mobile, GST..."
                [ngModel]="listSearch()"
                (ngModelChange)="listSearch.set($event)"
              />
            </div>

            <div class="filter-select-col">
              <label class="filter-lbl-top">Customer Type</label>
              <div class="select-wrap">
                <select class="filter-select" [ngModel]="listTypeFilter()" (ngModelChange)="listTypeFilter.set($event)">
                  <option value="All Types">All Types</option>
                  <option value="B2B / HORECA">B2B / HORECA</option>
                  <option value="Individual">Individual</option>
                  <option value="Retailer">Retailer</option>
                </select>
                <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-select-col">
              <label class="filter-lbl-top">Status</label>
              <div class="select-wrap">
                <select class="filter-select" [ngModel]="listStatusFilter()" (ngModelChange)="listStatusFilter.set($event)">
                  <option value="All Status">All Status</option>
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="Blocked">Blocked</option>
                </select>
                <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-select-col">
              <label class="filter-lbl-top">Preferred Warehouse</label>
              <div class="select-wrap">
                <select class="filter-select" [ngModel]="listWarehouseFilter()" (ngModelChange)="listWarehouseFilter.set($event)">
                  <option value="All Warehouse">All Warehouse</option>
                  <option value="Ooty">Ooty</option>
                  <option value="Coonoor">Coonoor</option>
                  <option value="Kotagiri">Kotagiri</option>
                </select>
                <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
              </div>
            </div>

            <div class="filter-btns-end">
              <button type="button" class="btn-reset-white" (click)="resetListFilters()">
                <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>
                <span>Reset</span>
              </button>
              <button type="button" class="btn-apply-orange" (click)="applyListFilters()">
                <span class="material-symbols-outlined" aria-hidden="true">filter_alt</span>
                <span>Apply</span>
              </button>
            </div>
          </div>

          <div class="table-card-full">
            <div class="table-responsive">
              <table class="cust-table cust-table-peach-head">
                <thead>
                  <tr>
                    <th style="width: 40px;"><input type="checkbox" aria-label="Select all customers" /></th>
                    <th>CUSTOMER ID</th>
                    <th>CUSTOMER NAME</th>
                    <th>CUSTOMER TYPE</th>
                    <th>MOBILE NUMBER</th>
                    <th>GST STATUS</th>
                    <th>PREFERRED WAREHOUSE</th>
                    <th>TOTAL ORDERS</th>
                    <th>LAST PURCHASE</th>
                    <th>STATUS</th>
                    <th class="text-right">ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr *ngFor="let c of pagedListCustomers()" class="clickable-row" (click)="openCustomerProfile(c)">
                    <td (click)="$event.stopPropagation()"><input type="checkbox" [attr.aria-label]="'Select ' + c.name" /></td>
                    <td class="cell-id">{{ c.id }}</td>
                    <td class="cell-bold">{{ c.name }}</td>
                    <td>
                      <span class="type-badge" [ngClass]="getCustomerTypeClass(c.type)">{{ c.type }}</span>
                    </td>
                    <td>{{ c.mobile }}</td>
                    <td>
                      <span class="gst-inline-status" [ngClass]="getGstInlineClass(c.gstStatus)">
                        <span class="material-symbols-outlined gst-ico" aria-hidden="true">{{ getGstInlineIcon(c.gstStatus) }}</span>
                        <span>{{ c.gstStatus }}</span>
                      </span>
                    </td>
                    <td>{{ c.warehouse }}</td>
                    <td class="cell-bold">{{ c.totalOrders }}</td>
                    <td class="cell-muted">{{ c.lastPurchase }}</td>
                    <td>
                      <span class="status-pill" [ngClass]="getCustomerStatusClass(c.status)">{{ c.status }}</span>
                    </td>
                    <td class="text-right" (click)="$event.stopPropagation()">
                      <div class="row-actions-inline">
                        <button type="button" class="ico-btn-plain" title="View customer" (click)="openCustomerProfile(c)">
                          <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                        </button>
                        <button type="button" class="ico-btn-plain" title="More actions" (click)="openCustomerGstOrDetails(c)">
                          <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="pagination-footer-bar">
              <div class="pag-info">Showing {{ listPageStart() }} - {{ listPageEnd() }} of {{ filteredListCustomers().length }} customers</div>
              <div class="pag-right-controls">
                <div class="rows-per-page">
                  <span>Rows per page:</span>
                  <div class="select-wrap sm">
                    <select class="filter-select sm" [ngModel]="listPageSize()" (ngModelChange)="listPageSize.set(+$event); listPage.set(1)">
                      <option [ngValue]="10">10</option>
                      <option [ngValue]="20">20</option>
                    </select>
                    <span class="material-symbols-outlined select-chev sm" aria-hidden="true">expand_more</span>
                  </div>
                </div>
                <div class="page-btns-row">
                  <button type="button" class="pg-btn" [disabled]="listPage() === 1" (click)="listPage.set(1)">«</button>
                  <button type="button" class="pg-btn" [disabled]="listPage() === 1" (click)="listPage.set(listPage() - 1)">‹</button>
                  <button
                    type="button"
                    *ngFor="let p of listPagesArray()"
                    class="pg-btn"
                    [class.active]="listPage() === p"
                    (click)="listPage.set(p)"
                  >
                    {{ p }}
                  </button>
                  <button type="button" class="pg-btn" [disabled]="listPage() === listTotalPages()" (click)="listPage.set(listPage() + 1)">›</button>
                  <button type="button" class="pg-btn" [disabled]="listPage() === listTotalPages()" (click)="listPage.set(listTotalPages())">»</button>
                </div>
              </div>
            </div>
          </div>
        </ng-container>

        <!-- SUB-VIEW B: CUSTOMER DETAILS TAB -->
        <ng-container *ngIf="currentView() === 'customer_details'">
          <div class="details-two-col-grid">
            <tohfa-section-card title="Customer Profile Summary" icon="person" headerTone="peach">
              <div class="kv-spec-list">
                <div class="kv-spec-row">
                  <span class="kv-k">Customer ID</span>
                  <span class="kv-v">{{ activeCustomer().id }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Customer Name</span>
                  <span class="kv-v">{{ activeCustomer().name }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Customer Type</span>
                  <span class="kv-v">{{ activeCustomer().type }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Mobile Number</span>
                  <span class="kv-v">{{ activeCustomer().mobile }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Preferred Warehouse</span>
                  <span class="kv-v">{{ activeCustomer().warehouse }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Account Status</span>
                  <span class="status-pill" [ngClass]="getCustomerStatusClass(activeCustomer().status)">{{ activeCustomer().status }}</span>
                </div>
              </div>
              <div style="margin-top: 16px;">
                <button type="button" class="btn-primary-orange" (click)="openGstForActiveCustomer()">
                  <span class="material-symbols-outlined" aria-hidden="true">apartment</span>
                  <span>View GST &amp; Business Details</span>
                </button>
              </div>
            </tohfa-section-card>

            <tohfa-section-card title="Activity Snapshot" icon="shopping_bag" headerTone="peach">
              <div class="kv-spec-list">
                <div class="kv-spec-row">
                  <span class="kv-k">Total Orders</span>
                  <span class="kv-v">{{ activeCustomer().totalOrders }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Last Purchase</span>
                  <span class="kv-v">{{ activeCustomer().lastPurchase }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">GST Compliance</span>
                  <span class="kv-v">{{ activeCustomer().gstStatus }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Registered Since</span>
                  <span class="kv-v">{{ activeCustomer().regDate }}</span>
                </div>
              </div>
            </tohfa-section-card>
          </div>
        </ng-container>

        <!-- SUB-VIEW C: PURCHASE HISTORY TAB -->
        <ng-container *ngIf="currentView() === 'purchase_history'">
          <tohfa-section-card [title]="'Purchase History — ' + activeCustomer().name" icon="history" headerTone="peach" [noPadding]="true">
            <div class="table-responsive">
              <table class="cust-table">
                <thead>
                  <tr>
                    <th>ORDER ID</th>
                    <th>DATE</th>
                    <th>WAREHOUSE</th>
                    <th>ITEMS</th>
                    <th>AMOUNT</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td class="cell-id">SO-00841</td>
                    <td>01 Oct 2026</td>
                    <td>{{ activeCustomer().warehouse }}</td>
                    <td>Tomato · Grade 1 (20 kg)</td>
                    <td class="cell-bold">₹1,160</td>
                    <td><span class="status-pill status-active">Delivered</span></td>
                  </tr>
                  <tr>
                    <td class="cell-id">SO-00818</td>
                    <td>24 Sep 2026</td>
                    <td>{{ activeCustomer().warehouse }}</td>
                    <td>Carrot · Grade 2 (25 kg)</td>
                    <td class="cell-bold">₹1,250</td>
                    <td><span class="status-pill status-active">Delivered</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </tohfa-section-card>
        </ng-container>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 3: GST & BUSINESS LIST (IMAGE 3)                               -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'gst_business'" class="view-content fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">business_center</span>
            </div>
            <div>
              <h1 class="page-title">GST &amp; Business</h1>
              <p class="page-subtitle">Manage business customers, GST details, and billing information.</p>
            </div>
          </div>
          <div class="header-right">
            <button type="button" class="btn-back-outline" (click)="navigateTo('dashboard')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back</span>
            </button>
            <button type="button" class="btn-primary-orange" (click)="navigateTo('add_customer')">
              <span class="material-symbols-outlined" aria-hidden="true">add</span>
              <span>Add Customer</span>
            </button>
          </div>
        </header>

        <div class="tabs-pill-bar">
          <button
            type="button"
            class="tab-pill-btn"
            [class.active]="gstTab() === 'all'"
            (click)="gstTab.set('all'); gstPage.set(1)"
          >
            Business Customers
          </button>
          <button
            type="button"
            class="tab-pill-btn"
            [class.active]="gstTab() === 'incomplete'"
            (click)="gstTab.set('incomplete'); gstPage.set(1)"
          >
            Incomplete ({{ incompleteGstCount() }})
          </button>
        </div>

        <div class="filter-bar-inline-card">
          <div class="filter-search-col">
            <span class="material-symbols-outlined search-ico" aria-hidden="true">search</span>
            <input
              type="text"
              class="filter-input"
              placeholder="Search by Customer Name, Customer ID, GSTIN..."
              [ngModel]="gstSearch()"
              (ngModelChange)="gstSearch.set($event)"
            />
          </div>

          <div class="filter-select-col">
            <label class="filter-lbl-top">Customer Type</label>
            <div class="select-wrap">
              <select class="filter-select" [ngModel]="gstTypeFilter()" (ngModelChange)="gstTypeFilter.set($event)">
                <option value="All Types">All Types</option>
                <option value="B2B">B2B</option>
                <option value="Supplier">Supplier</option>
                <option value="HORECA">HORECA</option>
                <option value="Distributor">Distributor</option>
                <option value="Retailer">Retailer</option>
              </select>
              <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
            </div>
          </div>

          <div class="filter-select-col">
            <label class="filter-lbl-top">GST Status</label>
            <div class="select-wrap">
              <select class="filter-select" [ngModel]="gstStatusFilter()" (ngModelChange)="gstStatusFilter.set($event)">
                <option value="All GST Status">All GST Status</option>
                <option value="Recorded">Recorded</option>
                <option value="Missing">Missing</option>
              </select>
              <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
            </div>
          </div>

          <div class="filter-select-col">
            <label class="filter-lbl-top">Billing Status</label>
            <div class="select-wrap">
              <select class="filter-select" [ngModel]="billingStatusFilter()" (ngModelChange)="billingStatusFilter.set($event)">
                <option value="All Billing Status">All Billing Status</option>
                <option value="Active">Active</option>
                <option value="Incomplete">Incomplete</option>
              </select>
              <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
            </div>
          </div>

          <div class="filter-btns-end">
            <button type="button" class="btn-reset-white" (click)="resetGstFilters()">
              <span class="material-symbols-outlined" aria-hidden="true">restart_alt</span>
              <span>Reset</span>
            </button>
            <button type="button" class="btn-apply-orange" (click)="gstPage.set(1); showToast('GST filters applied.')">
              <span class="material-symbols-outlined" aria-hidden="true">filter_alt</span>
              <span>Apply</span>
            </button>
          </div>
        </div>

        <div class="table-card-full">
          <div class="table-responsive">
            <table class="cust-table cust-table-peach-head">
              <thead>
                <tr>
                  <th style="width: 40px;"><input type="checkbox" aria-label="Select all business customers" /></th>
                  <th>CUSTOMER ID</th>
                  <th>BUSINESS CUSTOMER NAME</th>
                  <th>CUSTOMER TYPE</th>
                  <th>GSTIN</th>
                  <th>BILLING ADDRESS</th>
                  <th>GST STATUS</th>
                  <th>BILLING STATUS</th>
                  <th>LAST UPDATED</th>
                  <th class="text-right">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                <tr *ngFor="let g of pagedGstRecords()" class="clickable-row" (click)="openGstDetail(g)">
                  <td (click)="$event.stopPropagation()"><input type="checkbox" [attr.aria-label]="'Select ' + g.businessName" /></td>
                  <td class="cell-id">{{ g.id }}</td>
                  <td class="cell-bold">{{ g.businessName }}</td>
                  <td>
                    <span class="type-badge" [ngClass]="getCustomerTypeClass(g.customerType)">{{ g.customerType }}</span>
                  </td>
                  <td class="cell-mono">{{ g.gstin || '—' }}</td>
                  <td class="cell-muted">{{ g.billingAddress }}</td>
                  <td>
                    <span class="gst-inline-status" [class.gst-ok]="g.gstStatus === 'Recorded'" [class.gst-warn]="g.gstStatus === 'Missing'">
                      <span class="material-symbols-outlined gst-ico" aria-hidden="true">{{ g.gstStatus === 'Recorded' ? 'check_circle' : 'warning' }}</span>
                      <span>{{ g.gstStatus }}</span>
                    </span>
                  </td>
                  <td>
                    <span class="status-pill" [class.status-active]="g.billingStatus === 'Active'" [class.status-blocked]="g.billingStatus === 'Incomplete'">
                      {{ g.billingStatus }}
                    </span>
                  </td>
                  <td class="cell-muted">{{ g.lastUpdated }}</td>
                  <td class="text-right" (click)="$event.stopPropagation()">
                    <div class="row-actions-inline">
                      <button type="button" class="ico-btn-plain" title="View GST details" (click)="openGstDetail(g)">
                        <span class="material-symbols-outlined" aria-hidden="true">visibility</span>
                      </button>
                      <button type="button" class="ico-btn-plain" title="Edit GST details" (click)="openGstDetail(g, true)">
                        <span class="material-symbols-outlined" aria-hidden="true">more_vert</span>
                      </button>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="pagination-footer-bar">
            <div class="pag-info">Showing {{ gstPageStart() }} - {{ gstPageEnd() }} of {{ filteredGstRecords().length }} business customers</div>
            <div class="pag-right-controls">
              <div class="rows-per-page">
                <span>Rows per page:</span>
                <div class="select-wrap sm">
                  <select class="filter-select sm" [ngModel]="gstPageSize()" (ngModelChange)="gstPageSize.set(+$event); gstPage.set(1)">
                    <option [ngValue]="10">10</option>
                    <option [ngValue]="20">20</option>
                  </select>
                  <span class="material-symbols-outlined select-chev sm" aria-hidden="true">expand_more</span>
                </div>
              </div>
              <div class="page-btns-row">
                <button type="button" class="pg-btn" [disabled]="gstPage() === 1" (click)="gstPage.set(1)">«</button>
                <button type="button" class="pg-btn" [disabled]="gstPage() === 1" (click)="gstPage.set(gstPage() - 1)">‹</button>
                <button
                  type="button"
                  *ngFor="let p of gstPagesArray()"
                  class="pg-btn"
                  [class.active]="gstPage() === p"
                  (click)="gstPage.set(p)"
                >
                  {{ p }}
                </button>
                <button type="button" class="pg-btn" [disabled]="gstPage() === gstTotalPages()" (click)="gstPage.set(gstPage() + 1)">›</button>
                <button type="button" class="pg-btn" [disabled]="gstPage() === gstTotalPages()" (click)="gstPage.set(gstTotalPages())">»</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 4: GST & BUSINESS DETAILS (IMAGE 4)                            -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'gst_detail'" class="view-content fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">business_center</span>
            </div>
            <div>
              <h1 class="page-title">GST &amp; Business Details</h1>
              <p class="page-subtitle">View and manage customer GST and business information.</p>
            </div>
          </div>
          <div class="header-right">
            <button type="button" class="btn-back-outline" (click)="navigateTo('gst_business')">
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              <span>Back</span>
            </button>
            <button *ngIf="!gstEditMode()" type="button" class="btn-edit-outline" (click)="gstEditMode.set(true)">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
              <span>Edit</span>
            </button>
            <button *ngIf="gstEditMode()" type="button" class="btn-primary-orange" (click)="saveGstDetailChanges()">
              <span class="material-symbols-outlined" aria-hidden="true">save</span>
              <span>Save Changes</span>
            </button>
          </div>
        </header>

        <div class="details-two-col-grid">
          <!-- LEFT COLUMN: Customer Summary + Business Identity -->
          <div class="details-col-stack">
            <div class="tohfa-card">
              <h3 class="detail-card-heading">Customer Summary</h3>
              <div class="kv-spec-list">
                <div class="kv-spec-row">
                  <span class="kv-k">Customer name</span>
                  <span class="kv-v">{{ activeGstRecord().shortName }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Customer ID</span>
                  <span class="kv-v">{{ activeGstRecord().id }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Customer type</span>
                  <span class="kv-v">{{ activeGstRecord().customerType }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">GST/business record status</span>
                  <span class="kv-v">{{ activeGstRecord().gstStatus }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Missing required information</span>
                  <span class="kv-v">{{ activeGstRecord().billingStatus === 'Incomplete' ? 'GSTIN & Address' : 'None' }}</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Invoices issued</span>
                  <span class="kv-v">None</span>
                </div>
                <div class="kv-spec-row">
                  <span class="kv-k">Last updated</span>
                  <span class="kv-v">{{ activeGstRecord().lastUpdated }}, 10:00</span>
                </div>
              </div>
            </div>

            <div class="tohfa-card">
              <h3 class="detail-card-heading">Business Identity</h3>
              <div class="form-field-stack">
                <div class="form-group">
                  <label class="form-lbl">Legal/business name <span class="req">*</span></label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().businessName" />
                </div>

                <div class="form-group">
                  <label class="form-lbl">Business type <span class="req">*</span></label>
                  <div class="select-wrap">
                    <select class="form-control form-select" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().businessType">
                      <option value="Wholesale trader">Wholesale trader</option>
                      <option value="HORECA / Hospitality">HORECA / Hospitality</option>
                      <option value="Retailer">Retailer</option>
                      <option value="Distributor">Distributor</option>
                    </select>
                    <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
                  </div>
                </div>

                <div class="form-group">
                  <label class="form-lbl">Contact person</label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().contactPerson" />
                </div>

                <div class="form-group">
                  <label class="form-lbl">Business phone</label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().businessPhone" />
                </div>

                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-lbl">Business email</label>
                  <input type="email" class="form-control" [disabled]="!gstEditMode()" placeholder="Optional" [(ngModel)]="activeGstRecord().businessEmail" />
                </div>
              </div>
            </div>
          </div>

          <!-- RIGHT COLUMN: GST Details + Billing Address -->
          <div class="details-col-stack">
            <div class="tohfa-card">
              <h3 class="detail-card-heading">GST Details</h3>
              <div class="form-field-stack">
                <div class="form-group">
                  <label class="form-lbl">GSTIN</label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().gstin" />
                  <span class="field-hint-italic">Format is checked. It is recorded, not verified with GST.</span>
                </div>

                <div class="form-group">
                  <label class="form-lbl">Registered business name</label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().businessName" />
                </div>

                <div class="form-group">
                  <label class="form-lbl">GST registered address</label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [value]="activeGstRecord().addressLine1 + ', ' + activeGstRecord().city" />
                </div>

                <div class="form-group">
                  <label class="form-lbl-lock">
                    <span>GST registration status</span>
                    <span class="material-symbols-outlined lock-ico" aria-hidden="true">lock</span>
                  </label>
                  <div class="readonly-locked-box">Not verified (no verification service is integrated)</div>
                </div>

                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-lbl-lock">
                    <span>Verification reference or date</span>
                    <span class="material-symbols-outlined lock-ico" aria-hidden="true">lock</span>
                  </label>
                  <div class="readonly-locked-box">Not supported</div>
                </div>
              </div>
            </div>

            <div class="tohfa-card">
              <h3 class="detail-card-heading">Billing Address</h3>
              <div class="form-field-stack">
                <div class="form-group">
                  <label class="form-lbl">Address line 1 <span class="req">*</span></label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().addressLine1" />
                </div>

                <div class="form-group">
                  <label class="form-lbl">Address line 2</label>
                  <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().addressLine2" />
                </div>

                <div class="two-col-fields">
                  <div class="form-group">
                    <label class="form-lbl">City <span class="req">*</span></label>
                    <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().city" />
                  </div>
                  <div class="form-group">
                    <label class="form-lbl">State <span class="req">*</span></label>
                    <div class="select-wrap">
                      <select class="form-control form-select" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().state">
                        <option value="Tamil Nadu">Tamil Nadu</option>
                        <option value="Kerala">Kerala</option>
                        <option value="Karnataka">Karnataka</option>
                      </select>
                      <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
                    </div>
                  </div>
                </div>

                <div class="two-col-fields">
                  <div class="form-group" style="margin-bottom: 0;">
                    <label class="form-lbl">PIN code <span class="req">*</span></label>
                    <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().pinCode" />
                  </div>
                  <div class="form-group" style="margin-bottom: 0;">
                    <label class="form-lbl">Country</label>
                    <input type="text" class="form-control" [disabled]="!gstEditMode()" [(ngModel)]="activeGstRecord().country" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 5: ADD CUSTOMER (IMAGE 5 - SA-M10-S05)                         -->
      <!-- =================================================================== -->
      <div *ngIf="currentView() === 'add_customer'" class="view-content fade-in">
        <header class="page-top-header">
          <div class="header-left">
            <div class="page-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">person_add</span>
            </div>
            <div>
              <h1 class="page-title">Add Customer</h1>
              <p class="page-subtitle">Create a new customer by adding their personal, business and address details.</p>
            </div>
          </div>
        </header>

        <div class="add-cust-two-col-grid">
          <!-- LEFT COLUMN: Personal Information + Address -->
          <div class="details-col-stack">
            <tohfa-section-card title="Personal Information" headerTone="peach">
              <div class="form-field-stack">
                <div class="form-group">
                  <label class="form-lbl">Customer name <span class="req">*</span></label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.name" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">Mobile number <span class="req">*</span></label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.mobile" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">Email</label>
                  <input type="email" class="form-control" [(ngModel)]="newCustomer.email" />
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-lbl">Customer type</label>
                  <div class="select-wrap">
                    <select class="form-control form-select" [(ngModel)]="newCustomer.type">
                      <option value="B2B">B2B</option>
                      <option value="Individual">Individual</option>
                      <option value="HORECA">HORECA</option>
                      <option value="Retailer">Retailer</option>
                    </select>
                    <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
                  </div>
                </div>
              </div>
            </tohfa-section-card>

            <tohfa-section-card title="Address" headerTone="peach">
              <div class="form-field-stack">
                <div class="form-group">
                  <label class="form-lbl">Address line 1</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.addressLine1" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">Address line 2</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.addressLine2" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">City</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.city" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">State</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.state" />
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-lbl">PIN code</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.pinCode" />
                </div>
              </div>
            </tohfa-section-card>
          </div>

          <!-- RIGHT COLUMN: Business Information + Preferences -->
          <div class="details-col-stack">
            <tohfa-section-card title="Business Information" headerTone="peach">
              <div class="form-field-stack">
                <div class="form-group">
                  <label class="form-lbl">Business/legal name</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.businessName" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">Business type</label>
                  <div class="select-wrap">
                    <select class="form-control form-select" [(ngModel)]="newCustomer.businessType">
                      <option value=""></option>
                      <option value="Wholesale trader">Wholesale trader</option>
                      <option value="HORECA">HORECA</option>
                      <option value="Retailer">Retailer</option>
                      <option value="Distributor">Distributor</option>
                    </select>
                    <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
                  </div>
                </div>
                <div class="form-group">
                  <label class="form-lbl">GSTIN (if applicable)</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.gstin" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">Business address line 1</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.businessAddress1" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">City</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.businessCity" />
                </div>
                <div class="form-group">
                  <label class="form-lbl">State</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.businessState" />
                </div>
                <div class="form-group" style="margin-bottom: 0;">
                  <label class="form-lbl">PIN code</label>
                  <input type="text" class="form-control" [(ngModel)]="newCustomer.businessPin" />
                </div>
              </div>
            </tohfa-section-card>

            <tohfa-section-card title="Preferences" headerTone="peach">
              <div class="form-field-stack">
                <div class="form-group" style="margin-bottom: 6px;">
                  <label class="form-lbl">Preferred warehouse (optional)</label>
                  <div class="select-wrap">
                    <select class="form-control form-select" [(ngModel)]="newCustomer.preferredWarehouse">
                      <option value="None">None</option>
                      <option value="Ooty">Ooty</option>
                      <option value="Coonoor">Coonoor</option>
                      <option value="Kotagiri">Kotagiri</option>
                    </select>
                    <span class="material-symbols-outlined select-chev" aria-hidden="true">expand_more</span>
                  </div>
                </div>
                <p class="pref-muted-note">Communication preferences are not configured, so they are not collected.</p>
              </div>
            </tohfa-section-card>
          </div>
        </div>

        <div class="add-cust-footer-actions">
          <button type="button" class="btn-back-outline" (click)="navigateTo('dashboard')">Cancel</button>
          <button type="button" class="btn-primary-orange" (click)="saveNewCustomer()">Save Customer</button>
        </div>

        <div class="screen-id-footer">SA-M10-S05 · Add Customer</div>
      </div>

      <!-- =================================================================== -->
      <!-- VIEW 6: DISPUTES & MEDIATION                                        -->
      <!-- =================================================================== -->
      <tohfa-disputes-mediation
        *ngIf="currentView() === 'disputes'"
        [fromDashboard]="fromDashboard()"
        (backClick)="fromDashboard() ? backToDashboard() : navigateTo('dashboard')"
        (notify)="showToast($event)"
      ></tohfa-disputes-mediation>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-height: 100%;
        background-color: var(--tohfa-page, #f7f5ee);
        font-family: var(--font, 'Poppins', sans-serif);
        color: var(--tohfa-ink, #1d2420);
      }

      .customers-container {
        width: 100%;
        padding: 0 0 32px 0;
        margin: 0;
        box-sizing: border-box;
      }

      .view-content {
        width: 100%;
      }

      .customers-container .tohfa-card {
        width: 100%;
        box-sizing: border-box;
      }

      .fade-in {
        animation: fadeIn 0.16s ease-out;
      }

      @keyframes fadeIn {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .toast-popup {
        position: fixed;
        bottom: 24px;
        right: 28px;
        background: #1e8e5a;
        color: #ffffff;
        padding: 11px 18px;
        border-radius: 10px;
        font-size: 13px;
        font-weight: 600;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
        display: flex;
        align-items: center;
        gap: 8px;
        z-index: 9999;
        cursor: pointer;
      }

      /* HEADER */
      .page-top-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        margin-bottom: 14px;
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
        font-size: 22px;
      }

      .page-title {
        font-size: 22px;
        font-weight: 800;
        color: var(--tohfa-ink, #1d2420);
        margin: 0;
        line-height: 1.2;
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
        gap: 10px;
      }

      .btn-primary-orange {
        background: var(--tohfa-amber, #e48932);
        color: #ffffff;
        border: none;
        border-radius: 10px;
        padding: 9px 18px;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-primary-orange:hover {
        background: var(--tohfa-amber-hover, #c97420);
      }

      .btn-primary-orange .material-symbols-outlined {
        font-size: 17px;
      }

      .btn-back-outline,
      .btn-edit-outline {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 10px;
        padding: 8px 16px;
        font-size: 12.5px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-back-outline:hover,
      .btn-edit-outline:hover {
        background: #faf7f0;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-ink, #1d2420);
      }

      .btn-back-outline .material-symbols-outlined,
      .btn-edit-outline .material-symbols-outlined {
        font-size: 16px;
      }

      /* DASHBOARD TOP GRID */
      .dash-top-row {
        display: grid;
        grid-template-columns: 1.85fr 1fr;
        gap: 14px;
        margin-bottom: 14px;
        align-items: stretch;
      }

      .dash-kpi-grid-3x2 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
      }

      .reg-period-card {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        padding: 16px 18px;
        height: 100%;
      }

      .reg-card-title {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 12px 0;
      }

      .reg-bars-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .reg-bar-row {
        display: grid;
        grid-template-columns: 76px 1fr 20px;
        align-items: center;
        gap: 10px;
      }

      .reg-week-lbl {
        font-size: 11.5px;
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .reg-bar-track {
        height: 8px;
        border-radius: 999px;
        background: #f0eee4;
        overflow: hidden;
      }

      .reg-bar-fill {
        height: 100%;
        border-radius: 999px;
        background: var(--tohfa-amber, #e48932);
      }

      .reg-week-val {
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
      }

      .reg-period-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-top: 10px;
        margin-top: 12px;
        border-top: 1px solid #f0eee4;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .reg-period-foot strong {
        color: var(--tohfa-brown, #8a4e15);
        font-weight: 700;
      }

      /* QUICK ACTIONS */
      .dash-qa-container {
        margin-bottom: 14px;
        padding: 14px 18px;
      }

      .section-heading-sm {
        font-size: 14px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0 0 10px 0;
      }

      .dash-qa-grid-3 {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 12px;
      }

      /* TABLES */
      .table-card-container {
        padding: 14px 18px;
      }

      .table-card-full {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: var(--r-card, 14px);
        overflow: hidden;
      }

      .card-head-flex {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 14px;
      }

      .link-view-all {
        background: transparent;
        border: none;
        padding: 4px 8px;
        color: var(--tohfa-amber-active, #a8610f);
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        border-radius: 6px;
      }

      .link-view-all:hover {
        background: #fbeede;
      }

      .link-view-all .material-symbols-outlined {
        font-size: 15px;
      }

      .table-responsive {
        overflow-x: auto;
      }

      .cust-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 12.5px;
      }

      .cust-table thead th {
        text-align: left;
        font-size: 10px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: var(--tohfa-muted, #9aa294);
        padding: 11px 14px;
        border-bottom: 1px solid #f0eee4;
        white-space: nowrap;
      }

      .cust-table-peach-head thead th {
        background: #faf3eb;
        color: #695b4c;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
        padding: 12px 14px;
      }

      .cust-table thead th.text-right {
        text-align: right;
      }

      .cust-table tbody td {
        padding: 12px 14px;
        border-bottom: 1px solid #f0eee4;
        color: var(--tohfa-ink, #1d2420);
        vertical-align: middle;
        white-space: nowrap;
      }

      .cust-table tbody tr:last-child td {
        border-bottom: none;
      }

      .clickable-row {
        cursor: pointer;
        transition: background-color 0.14s ease;
      }

      .clickable-row:hover {
        background: #faf8f2;
      }

      .cell-id {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .cell-bold {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .cell-muted {
        color: var(--tohfa-slate, #5c6b63);
        font-size: 12px;
      }

      .cell-mono {
        font-family: 'Poppins', monospace;
        font-size: 12px;
        font-weight: 500;
      }

      .cust-name-cell {
        display: inline-flex;
        align-items: center;
        gap: 7px;
      }

      .row-user-ico {
        font-size: 16px;
        color: var(--tohfa-muted, #9aa294);
      }

      /* TYPE & STATUS BADGES */
      .type-badge {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
      }

      .type-badge.t-individual {
        background: #e4edf5;
        color: #2c6fb0;
      }

      .type-badge.t-business {
        background: #f0e9fb;
        color: #6b4fa0;
      }

      .type-badge.t-horeca {
        background: #e0f5f0;
        color: #0d7a64;
      }

      .type-badge.t-b2b {
        background: #fbeede;
        color: #8a4e15;
      }

      .type-badge.t-retailer {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .type-badge.t-distributor {
        background: #fdf3dc;
        color: #c98a02;
      }

      .status-pill {
        display: inline-block;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
      }

      .status-pill.status-active {
        background: #e6f5ed;
        color: #1e8e5a;
      }

      .status-pill.status-pending {
        background: #fdf3dc;
        color: #c98a02;
      }

      .status-pill.status-blocked,
      .status-pill.status-inactive {
        background: #fdecec;
        color: #b3261e;
      }

      .gst-inline-status {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 12px;
        font-weight: 600;
      }

      .gst-inline-status .gst-ico {
        font-size: 15px;
      }

      .gst-inline-status.gst-ok {
        color: #1e8e5a;
      }

      .gst-inline-status.gst-warn {
        color: #c98a02;
      }

      .gst-inline-status.gst-na {
        color: #9aa294;
      }

      .row-actions-inline {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .ico-btn-plain {
        background: transparent;
        border: none;
        color: var(--tohfa-slate, #5c6b63);
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }

      .ico-btn-plain:hover {
        background: #fbeede;
        color: var(--tohfa-brown, #8a4e15);
      }

      .ico-btn-plain .material-symbols-outlined {
        font-size: 17px;
      }

      /* TABS & FILTER TOOLBAR */
      .tabs-pill-bar {
        display: flex;
        gap: 10px;
        margin-bottom: 16px;
      }

      .tab-pill-btn {
        padding: 8px 18px;
        border-radius: 10px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        cursor: pointer;
      }

      .tab-pill-btn:hover {
        background: #faf7f0;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-ink, #1d2420);
      }

      .tab-pill-btn.active,
      .tab-pill-btn.active:hover {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      .filter-bar-inline-card {
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 14px 16px;
        margin-bottom: 16px;
        display: flex;
        align-items: flex-end;
        gap: 12px;
        flex-wrap: wrap;
      }

      .filter-search-col {
        position: relative;
        flex: 1.5;
        min-width: 230px;
      }

      .search-ico {
        position: absolute;
        left: 12px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 17px;
        color: var(--tohfa-muted, #9aa294);
        pointer-events: none;
      }

      .filter-input {
        width: 100%;
        height: 38px;
        padding: 8px 12px 8px 36px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 12.5px;
        color: var(--tohfa-ink, #1d2420);
        background: #fafaf7;
        outline: none;
        box-sizing: border-box;
      }

      .filter-input:focus {
        border-color: var(--tohfa-amber, #e48932);
        background: #ffffff;
      }

      .filter-select-col {
        display: flex;
        flex-direction: column;
        gap: 5px;
        flex: 1;
        min-width: 140px;
      }

      .filter-lbl-top {
        font-size: 11px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
      }

      .select-wrap {
        position: relative;
        width: 100%;
      }

      .select-wrap.sm {
        width: 64px;
      }

      .filter-select {
        width: 100%;
        height: 38px;
        appearance: none;
        -webkit-appearance: none;
        padding: 8px 30px 8px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        background: #ffffff;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        outline: none;
        cursor: pointer;
      }

      .filter-select.sm {
        height: 30px;
        padding: 4px 24px 4px 10px;
        font-size: 12px;
      }

      .select-chev {
        position: absolute;
        right: 9px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 18px;
        color: var(--tohfa-slate, #5c6b63);
        pointer-events: none;
      }

      .select-chev.sm {
        right: 5px;
        font-size: 16px;
      }

      .filter-btns-end {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .btn-reset-white {
        height: 38px;
        padding: 0 14px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 12.5px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-reset-white:hover {
        background: #faf9f5;
        border-color: #c7bfa9;
        color: var(--tohfa-ink, #1d2420);
      }

      .btn-reset-white .material-symbols-outlined,
      .btn-apply-orange .material-symbols-outlined {
        font-size: 16px;
      }

      .btn-apply-orange {
        height: 38px;
        padding: 0 18px;
        background: var(--tohfa-amber, #e48932);
        border: none;
        border-radius: 9px;
        font-size: 12.5px;
        font-weight: 700;
        color: #ffffff;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }

      .btn-apply-orange:hover {
        background: var(--tohfa-amber-hover, #c97420);
      }

      /* PAGINATION FOOTER */
      .pagination-footer-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 13px 18px;
        border-top: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
      }

      .pag-info {
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .pag-right-controls {
        display: flex;
        align-items: center;
        gap: 16px;
      }

      .rows-per-page {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 12px;
        color: var(--tohfa-slate, #5c6b63);
      }

      .page-btns-row {
        display: flex;
        align-items: center;
        gap: 5px;
      }

      .pg-btn {
        min-width: 28px;
        height: 28px;
        padding: 0 6px;
        border-radius: 6px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }

      .pg-btn:hover:not(:disabled):not(.active) {
        background: #faf5ee;
        border-color: var(--tohfa-amber, #e48932);
        color: var(--tohfa-amber-active, #a8610f);
      }

      .pg-btn:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }

      .pg-btn.active {
        background: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber, #e48932);
        color: #ffffff;
      }

      /* GST DETAILS & ADD CUSTOMER FORMS */
      .details-two-col-grid,
      .add-cust-two-col-grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 18px;
        align-items: start;
      }

      .details-col-stack {
        display: flex;
        flex-direction: column;
        gap: 18px;
      }

      .detail-card-heading {
        font-size: 14.5px;
        font-weight: 700;
        color: #5c3410;
        margin: 0 0 14px 0;
      }

      .kv-spec-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .kv-spec-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding-bottom: 8px;
        border-bottom: 1px solid #f4f1ea;
        font-size: 12.5px;
      }

      .kv-spec-row:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .kv-k {
        color: var(--tohfa-slate, #5c6b63);
        font-weight: 500;
      }

      .kv-v {
        color: var(--tohfa-ink, #1d2420);
        font-weight: 700;
        text-align: right;
      }

      .form-field-stack {
        display: flex;
        flex-direction: column;
      }

      .form-group {
        display: flex;
        flex-direction: column;
        gap: 5px;
        margin-bottom: 12px;
      }

      .form-lbl {
        font-size: 11.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
      }

      .form-lbl-lock {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
      }

      .lock-ico {
        font-size: 13px;
        color: var(--tohfa-muted, #9aa294);
      }

      .req {
        color: #b3261e;
      }

      .form-control {
        width: 100%;
        height: 38px;
        padding: 8px 12px;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-ink, #1d2420);
        background: #ffffff;
        outline: none;
        box-sizing: border-box;
      }

      .form-control:focus {
        border-color: var(--tohfa-amber, #e48932);
      }

      .form-control:disabled {
        background: #ffffff;
        color: var(--tohfa-ink, #1d2420);
        opacity: 1;
      }

      .form-select {
        appearance: none;
        -webkit-appearance: none;
        padding-right: 32px;
      }

      .field-hint-italic {
        font-size: 11px;
        font-style: italic;
        color: var(--tohfa-muted, #9aa294);
      }

      .readonly-locked-box {
        background: #ece9e1;
        border: 1px solid #e0dcd1;
        border-radius: 9px;
        padding: 10px 12px;
        font-size: 12.5px;
        color: #7a837d;
        font-weight: 500;
      }

      .two-col-fields {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;
      }

      .pref-muted-note {
        margin: 4px 0 0 0;
        font-size: 11px;
        color: var(--tohfa-muted, #9aa294);
      }

      .add-cust-footer-actions {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 12px;
        margin-top: 22px;
      }

      .screen-id-footer {
        text-align: center;
        font-size: 11px;
        color: var(--tohfa-muted, #9aa294);
        margin-top: 18px;
      }

      @media (max-width: 1200px) {
        .dash-top-row,
        .details-two-col-grid,
        .add-cust-two-col-grid {
          grid-template-columns: 1fr;
        }
        .dash-kpi-grid-3x2 {
          grid-template-columns: repeat(2, 1fr);
        }
      }
    `,
  ],
})
export class CustomersManagementComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly currentView = signal<CustomersView>('dashboard');
  readonly fromDashboard = signal(false);
  readonly toastMessage = signal<string | null>(null);

  // Dashboard Recent Customers (10 exact rows matching Image 1)
  readonly recentCustomers = signal<CustomerRecord[]>([
    { id: 'CUS-3911', name: 'Lakshmi Narayan', type: 'Individual', mobile: '+91 98xxxx4217', regDate: '08 Oct 2025', status: 'Pending Verification', gstStatus: 'Not Applicable', warehouse: 'Ooty', totalOrders: 3, lastPurchase: '01 Oct 2026' },
    { id: 'CUS-3907', name: 'Priya Nair', type: 'Individual', mobile: '+91 97xxxx6571', regDate: '12 Oct 2025', status: 'Active', gstStatus: 'Not Applicable', warehouse: 'Coonoor', totalOrders: 5, lastPurchase: '30 Sep 2026' },
    { id: 'CUS-3906', name: 'Ramesh Kumar', type: 'Business', mobile: '+91 99xxxx1120', regDate: '11 Oct 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 8, lastPurchase: '28 Sep 2026' },
    { id: 'CUS-3905', name: 'Shree Foods', type: 'HORECA', mobile: '+91 96xxxx7789', regDate: '10 Oct 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Kotagiri', totalOrders: 12, lastPurchase: '27 Sep 2026' },
    { id: 'CUS-3904', name: 'Green Mart', type: 'B2B', mobile: '+91 95xxxx3341', regDate: '09 Oct 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Coonoor', totalOrders: 9, lastPurchase: '25 Sep 2026' },
    { id: 'CUS-3903', name: 'Anitha Enterprises', type: 'Business', mobile: '+91 94xxxx9823', regDate: '08 Oct 2025', status: 'Pending Verification', gstStatus: 'GST Missing', warehouse: 'Ooty', totalOrders: 1, lastPurchase: '22 Sep 2026' },
    { id: 'CUS-3902', name: 'Kumar Stores', type: 'HORECA', mobile: '+91 93xxxx7712', regDate: '07 Oct 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Coonoor', totalOrders: 7, lastPurchase: '20 Sep 2026' },
    { id: 'CUS-3901', name: 'Fresh Market', type: 'B2B', mobile: '+91 92xxxx1087', regDate: '06 Oct 2025', status: 'Blocked', gstStatus: 'GST Missing', warehouse: 'Kotagiri', totalOrders: 2, lastPurchase: '18 Sep 2026' },
    { id: 'CUS-3900', name: 'Siva Traders', type: 'Business', mobile: '+91 91xxxx5566', regDate: '05 Oct 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 11, lastPurchase: '15 Sep 2026' },
    { id: 'CUS-3899', name: 'Nandhini Retail', type: 'Individual', mobile: '+91 90xxxx3345', regDate: '04 Oct 2025', status: 'Active', gstStatus: 'Not Applicable', warehouse: 'Coonoor', totalOrders: 4, lastPurchase: '12 Sep 2026' },
  ]);

  // Full Customer List (18 customers, Page 1 exact to Image 2)
  readonly customerList = signal<CustomerRecord[]>([
    { id: 'CUS-1012', name: 'Nilgiri Fresh Traders', type: 'B2B / HORECA', mobile: '+91 98765 0149', regDate: '01 Oct 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 9, lastPurchase: '01 Oct 2026' },
    { id: 'CUS-1013', name: 'Highland Agro Supplies', type: 'B2B / HORECA', mobile: '+91 98765 0156', regDate: '30 Sep 2025', status: 'Active', gstStatus: 'GST Missing', warehouse: 'Coonoor', totalOrders: 1, lastPurchase: '30 Sep 2026' },
    { id: 'CUS-1001', name: 'Anitha Raman', type: 'Individual', mobile: '+91 98765 0100', regDate: '27 Sep 2025', status: 'Active', gstStatus: 'Not Applicable', warehouse: 'Ooty', totalOrders: 2, lastPurchase: '27 Sep 2026' },
    { id: 'CUS-1004', name: 'Green Valley Resorts', type: 'B2B / HORECA', mobile: '+91 98765 0108', regDate: '25 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Kotagiri', totalOrders: 14, lastPurchase: '25 Sep 2026' },
    { id: 'CUS-1005', name: 'Ooty Organic Store', type: 'Retailer', mobile: '+91 98765 0112', regDate: '24 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 6, lastPurchase: '24 Sep 2026' },
    { id: 'CUS-1006', name: 'Mountain Fresh Mart', type: 'Retailer', mobile: '+91 98765 0118', regDate: '22 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Coonoor', totalOrders: 12, lastPurchase: '22 Sep 2026' },
    { id: 'CUS-1007', name: 'Blue Hills Hotel', type: 'B2B / HORECA', mobile: '+91 98765 0124', regDate: '20 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 18, lastPurchase: '20 Sep 2026' },
    { id: 'CUS-1008', name: 'Ecofresh Retail', type: 'Retailer', mobile: '+91 98765 0130', regDate: '18 Sep 2025', status: 'Active', gstStatus: 'GST Missing', warehouse: 'Kotagiri', totalOrders: 4, lastPurchase: '18 Sep 2026' },
    { id: 'CUS-1009', name: 'Ramesh Kumar', type: 'Individual', mobile: '+91 98765 0136', regDate: '16 Sep 2025', status: 'Inactive', gstStatus: 'Not Applicable', warehouse: 'Coonoor', totalOrders: 3, lastPurchase: '16 Sep 2026' },
    { id: 'CUS-1010', name: 'Nilgiris Cafe & Bistro', type: 'B2B / HORECA', mobile: '+91 98765 0142', regDate: '15 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 11, lastPurchase: '15 Sep 2026' },
    // Page 2 (8 more -> total 18)
    { id: 'CUS-1011', name: 'Hilltop Heritage Stay', type: 'B2B / HORECA', mobile: '+91 98765 0145', regDate: '14 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Ooty', totalOrders: 7, lastPurchase: '14 Sep 2026' },
    { id: 'CUS-1014', name: 'Kaveri Farms Retail', type: 'Retailer', mobile: '+91 98765 0162', regDate: '12 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Coonoor', totalOrders: 5, lastPurchase: '12 Sep 2026' },
    { id: 'CUS-1015', name: 'Deepa Sundaram', type: 'Individual', mobile: '+91 98765 0168', regDate: '10 Sep 2025', status: 'Active', gstStatus: 'Not Applicable', warehouse: 'Ooty', totalOrders: 2, lastPurchase: '10 Sep 2026' },
    { id: 'CUS-1016', name: 'Manoj Traders', type: 'B2B / HORECA', mobile: '+91 98765 0175', regDate: '08 Sep 2025', status: 'Blocked', gstStatus: 'GST Missing', warehouse: 'Kotagiri', totalOrders: 1, lastPurchase: '08 Sep 2026' },
    { id: 'CUS-1017', name: 'Gudalur Fresh Basket', type: 'Retailer', mobile: '+91 98765 0181', regDate: '06 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Coonoor', totalOrders: 6, lastPurchase: '06 Sep 2026' },
    { id: 'CUS-1018', name: 'Kavitha Selvam', type: 'Individual', mobile: '+91 98765 0188', regDate: '04 Sep 2025', status: 'Active', gstStatus: 'Not Applicable', warehouse: 'Ooty', totalOrders: 4, lastPurchase: '04 Sep 2026' },
    { id: 'CUS-1019', name: 'Tea Estate Kitchens', type: 'B2B / HORECA', mobile: '+91 98765 0194', regDate: '02 Sep 2025', status: 'Active', gstStatus: 'GST Recorded', warehouse: 'Kotagiri', totalOrders: 15, lastPurchase: '02 Sep 2026' },
    { id: 'CUS-1020', name: 'Arunachalam Stores', type: 'Retailer', mobile: '+91 98765 0199', regDate: '01 Sep 2025', status: 'Blocked', gstStatus: 'GST Missing', warehouse: 'Ooty', totalOrders: 1, lastPurchase: '01 Sep 2026' },
  ]);

  // Customer List Filters
  readonly listSearch = signal<string>('');
  readonly listTypeFilter = signal<string>('All Types');
  readonly listStatusFilter = signal<string>('All Status');
  readonly listWarehouseFilter = signal<string>('All Warehouse');
  readonly listPage = signal<number>(1);
  readonly listPageSize = signal<number>(10);

  readonly filteredListCustomers = computed(() => {
    const q = this.listSearch().trim().toLowerCase();
    const typeF = this.listTypeFilter();
    const statusF = this.listStatusFilter();
    const whF = this.listWarehouseFilter();

    return this.customerList().filter((c) => {
      const mQ = !q || c.id.toLowerCase().includes(q) || c.name.toLowerCase().includes(q) || c.mobile.toLowerCase().includes(q);
      const mT = typeF === 'All Types' || c.type === typeF;
      const mS = statusF === 'All Status' || c.status === statusF;
      const mW = whF === 'All Warehouse' || c.warehouse === whF;
      return mQ && mT && mS && mW;
    });
  });

  readonly listTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredListCustomers().length / this.listPageSize())));
  readonly listPagesArray = computed(() => {
    const arr: number[] = [];
    for (let i = 1; i <= this.listTotalPages(); i++) arr.push(i);
    return arr;
  });
  readonly pagedListCustomers = computed(() => {
    const start = (this.listPage() - 1) * this.listPageSize();
    return this.filteredListCustomers().slice(start, start + this.listPageSize());
  });
  readonly listPageStart = computed(() => (this.filteredListCustomers().length === 0 ? 0 : (this.listPage() - 1) * this.listPageSize() + 1));
  readonly listPageEnd = computed(() => Math.min(this.listPage() * this.listPageSize(), this.filteredListCustomers().length));

  // GST & Business Records (24 records, Page 1 exact to Image 3)
  readonly gstRecords = signal<GstBusinessRecord[]>([
    { id: 'CUS-1012', shortName: 'Nilgiri Fresh Traders', businessName: 'Nilgiri Fresh Traders Pvt Ltd', customerType: 'B2B', gstin: '33AABCN1234F1Z5', billingAddress: '44 Industrial Estate, Ooty, 643005', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '05 Oct 2026', businessType: 'Wholesale trader', contactPerson: 'Mr. Sundar', businessPhone: '9000012345', businessEmail: '', addressLine1: '44 Industrial Estate', addressLine2: '', city: 'Ooty', state: 'Tamil Nadu', pinCode: '643005', country: 'India' },
    { id: 'CUS-1013', shortName: 'Highland Agro Supplies', businessName: 'Highland Agro Supplies', customerType: 'Supplier', gstin: '', billingAddress: 'No billing address recorded', gstStatus: 'Missing', billingStatus: 'Incomplete', lastUpdated: '24 Sep 2026', businessType: 'Wholesale trader', contactPerson: 'Mr. Rajan', businessPhone: '9842100156', businessEmail: '', addressLine1: '', addressLine2: '', city: 'Coonoor', state: 'Tamil Nadu', pinCode: '643101', country: 'India' },
    { id: 'CUS-1015', shortName: 'Hotel Blue Hills', businessName: 'Hotel Blue Hills Pvt Ltd', customerType: 'HORECA', gstin: '33AABCH5678K1Z2', billingAddress: '1 Lake Road, Ooty, 643001', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '08 Oct 2026', businessType: 'HORECA / Hospitality', contactPerson: 'Mr. Vikram', businessPhone: '9842212345', businessEmail: 'accounts@bluehills.in', addressLine1: '1 Lake Road', addressLine2: '', city: 'Ooty', state: 'Tamil Nadu', pinCode: '643001', country: 'India' },
    { id: 'CUS-1016', shortName: 'Ooty Organic Foods', businessName: 'Ooty Organic Foods Pvt Ltd', customerType: 'B2B', gstin: '33AAACO3456B1Z9', billingAddress: '12 Main Bazaar, Ooty, 643001', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '03 Oct 2026', businessType: 'Wholesale trader', contactPerson: 'Ms. Priya', businessPhone: '9842311223', businessEmail: '', addressLine1: '12 Main Bazaar', addressLine2: '', city: 'Ooty', state: 'Tamil Nadu', pinCode: '643001', country: 'India' },
    { id: 'CUS-1017', shortName: 'Green Valley Distributors', businessName: 'Green Valley Distributors', customerType: 'Distributor', gstin: '33AACPG7890M1Z4', billingAddress: 'Kotagiri Road, Ooty, 643217', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '02 Oct 2026', businessType: 'Distributor', contactPerson: 'Mr. Karthik', businessPhone: '9842455667', businessEmail: '', addressLine1: 'Kotagiri Road', addressLine2: '', city: 'Ooty', state: 'Tamil Nadu', pinCode: '643217', country: 'India' },
    { id: 'CUS-1018', shortName: 'Coonoor Fresh Mart', businessName: 'Coonoor Fresh Mart', customerType: 'Retailer', gstin: '33AABCF1122N1Z6', billingAddress: 'Market Street, Coonoor, 643102', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '01 Oct 2026', businessType: 'Retailer', contactPerson: 'Mr. Suresh', businessPhone: '9842566778', businessEmail: '', addressLine1: 'Market Street', addressLine2: '', city: 'Coonoor', state: 'Tamil Nadu', pinCode: '643102', country: 'India' },
    { id: 'CUS-1019', shortName: 'Nilgiris Cafe & Bistro', businessName: 'Nilgiris Cafe & Bistro', customerType: 'HORECA', gstin: '33AADCN5567P1Z8', billingAddress: 'Club Road, Ooty, 643001', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '29 Sep 2026', businessType: 'HORECA / Hospitality', contactPerson: 'Chef Arvind', businessPhone: '9842677889', businessEmail: '', addressLine1: 'Club Road', addressLine2: '', city: 'Ooty', state: 'Tamil Nadu', pinCode: '643001', country: 'India' },
    { id: 'CUS-1020', shortName: 'Farmers Direct Exports', businessName: 'Farmers Direct Exports', customerType: 'B2B', gstin: '33AAAFD9900Q1Z3', billingAddress: 'Ettines Road, Coonoor, 643101', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '28 Sep 2026', businessType: 'Wholesale trader', contactPerson: 'Mr. Balaji', businessPhone: '9842788990', businessEmail: '', addressLine1: 'Ettines Road', addressLine2: '', city: 'Coonoor', state: 'Tamil Nadu', pinCode: '643101', country: 'India' },
    { id: 'CUS-1021', shortName: 'EcoFresh Retail Pvt Ltd', businessName: 'EcoFresh Retail Pvt Ltd', customerType: 'Retailer', gstin: '', billingAddress: 'No billing address recorded', gstStatus: 'Missing', billingStatus: 'Incomplete', lastUpdated: '26 Sep 2026', businessType: 'Retailer', contactPerson: 'Ms. Meena', businessPhone: '9842899001', businessEmail: '', addressLine1: '', addressLine2: '', city: 'Kotagiri', state: 'Tamil Nadu', pinCode: '643217', country: 'India' },
    { id: 'CUS-1022', shortName: 'Nilgiri Spices & Foods', businessName: 'Nilgiri Spices & Foods', customerType: 'B2B', gstin: '33AAAFS3344R1Z5', billingAddress: 'Lovedale, Ooty, 643003', gstStatus: 'Recorded', billingStatus: 'Active', lastUpdated: '25 Sep 2026', businessType: 'Wholesale trader', contactPerson: 'Mr. Ganesh', businessPhone: '9842900112', businessEmail: '', addressLine1: 'Lovedale', addressLine2: '', city: 'Ooty', state: 'Tamil Nadu', pinCode: '643003', country: 'India' },
    // Additional 14 records across Pages 2 & 3 -> total 24
    ...Array.from({ length: 14 }, (_, idx) => ({
      id: `CUS-${1023 + idx}`,
      shortName: `Nilgiri Partner ${idx + 1}`,
      businessName: `Nilgiri Partner Enterprises ${idx + 1}`,
      customerType: (idx % 2 === 0 ? 'B2B' : 'HORECA') as 'B2B' | 'HORECA',
      gstin: `33AABCP${1200 + idx}F1Z5`,
      billingAddress: `Main Road, Ooty, 64300${idx % 5 + 1}`,
      gstStatus: 'Recorded' as const,
      billingStatus: 'Active' as const,
      lastUpdated: '20 Sep 2026',
      businessType: 'Wholesale trader',
      contactPerson: 'Authorized Signatory',
      businessPhone: '9842000100',
      businessEmail: '',
      addressLine1: 'Main Road',
      addressLine2: '',
      city: 'Ooty',
      state: 'Tamil Nadu',
      pinCode: '643001',
      country: 'India',
    })),
  ]);

  // GST Filters
  readonly gstTab = signal<'all' | 'incomplete'>('all');
  readonly gstSearch = signal<string>('');
  readonly gstTypeFilter = signal<string>('All Types');
  readonly gstStatusFilter = signal<string>('All GST Status');
  readonly billingStatusFilter = signal<string>('All Billing Status');
  readonly gstPage = signal<number>(1);
  readonly gstPageSize = signal<number>(10);

  readonly incompleteGstCount = computed(() => this.gstRecords().filter((g) => g.billingStatus === 'Incomplete').length);

  readonly filteredGstRecords = computed(() => {
    const tab = this.gstTab();
    const q = this.gstSearch().trim().toLowerCase();
    const typeF = this.gstTypeFilter();
    const gstF = this.gstStatusFilter();
    const billF = this.billingStatusFilter();

    return this.gstRecords().filter((g) => {
      const mTab = tab === 'all' || g.billingStatus === 'Incomplete';
      const mQ = !q || g.id.toLowerCase().includes(q) || g.businessName.toLowerCase().includes(q) || g.gstin.toLowerCase().includes(q);
      const mT = typeF === 'All Types' || g.customerType === typeF;
      const mG = gstF === 'All GST Status' || g.gstStatus === gstF;
      const mB = billF === 'All Billing Status' || g.billingStatus === billF;
      return mTab && mQ && mT && mG && mB;
    });
  });

  readonly gstTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredGstRecords().length / this.gstPageSize())));
  readonly gstPagesArray = computed(() => {
    const arr: number[] = [];
    for (let i = 1; i <= this.gstTotalPages(); i++) arr.push(i);
    return arr;
  });
  readonly pagedGstRecords = computed(() => {
    const start = (this.gstPage() - 1) * this.gstPageSize();
    return this.filteredGstRecords().slice(start, start + this.gstPageSize());
  });
  readonly gstPageStart = computed(() => (this.filteredGstRecords().length === 0 ? 0 : (this.gstPage() - 1) * this.gstPageSize() + 1));
  readonly gstPageEnd = computed(() => Math.min(this.gstPage() * this.gstPageSize(), this.filteredGstRecords().length));

  // Active Selections
  readonly activeCustomer = signal<CustomerRecord>(this.customerList()[0]!);
  readonly activeGstRecord = signal<GstBusinessRecord>(this.gstRecords()[0]!);
  readonly gstEditMode = signal<boolean>(false);

  // Add Customer Form (Image 5)
  newCustomer = {
    name: '',
    mobile: '',
    email: '',
    type: 'B2B' as CustomerRecord['type'],
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    pinCode: '',
    businessName: '',
    businessType: '',
    gstin: '',
    businessAddress1: '',
    businessCity: '',
    businessState: '',
    businessPin: '',
    preferredWarehouse: 'None',
  };

  ngOnInit(): void {
    this.route.queryParams.subscribe((params) => {
      this.fromDashboard.set(params['from'] === 'dashboard');
      const view = params['view'] as CustomersView | undefined;
      if (
        view &&
        ['dashboard', 'customer_list', 'customer_details', 'purchase_history', 'gst_business', 'gst_detail', 'add_customer', 'disputes'].includes(view)
      ) {
        this.currentView.set(view);
      } else {
        this.currentView.set('dashboard');
      }
    });
  }

  backToDashboard(): void {
    void this.router.navigate(['/dashboard']);
  }

  navigateTo(view: CustomersView): void {
    this.currentView.set(view);
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: view === 'dashboard' ? {} : { view },
      queryParamsHandling: '',
    });
  }

  showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => this.toastMessage.set(null), 3200);
  }

  openFilteredCustomerList(type: string): void {
    this.listTypeFilter.set(type);
    this.listStatusFilter.set('All Status');
    this.listPage.set(1);
    this.navigateTo('customer_list');
  }

  openFilteredStatusList(status: string): void {
    this.listTypeFilter.set('All Types');
    this.listStatusFilter.set(status);
    this.listPage.set(1);
    this.navigateTo('customer_list');
  }

  resetListFilters(): void {
    this.listSearch.set('');
    this.listTypeFilter.set('All Types');
    this.listStatusFilter.set('All Status');
    this.listWarehouseFilter.set('All Warehouse');
    this.listPage.set(1);
  }

  applyListFilters(): void {
    this.listPage.set(1);
    this.showToast('Customer filters applied.');
  }

  resetGstFilters(): void {
    this.gstTab.set('all');
    this.gstSearch.set('');
    this.gstTypeFilter.set('All Types');
    this.gstStatusFilter.set('All GST Status');
    this.billingStatusFilter.set('All Billing Status');
    this.gstPage.set(1);
  }

  openCustomerProfile(c: CustomerRecord): void {
    this.activeCustomer.set(c);
    this.navigateTo('customer_details');
  }

  openCustomerGstOrDetails(c: CustomerRecord): void {
    const matchedGst = this.gstRecords().find((g) => g.id === c.id);
    if (matchedGst) {
      this.openGstDetail(matchedGst);
    } else {
      this.openCustomerProfile(c);
    }
  }

  openGstForActiveCustomer(): void {
    const matched = this.gstRecords().find((g) => g.id === this.activeCustomer().id) ?? this.gstRecords()[0]!;
    this.openGstDetail(matched);
  }

  openGstDetail(g: GstBusinessRecord, edit = false): void {
    this.activeGstRecord.set({ ...g });
    this.gstEditMode.set(edit);
    this.navigateTo('gst_detail');
  }

  saveGstDetailChanges(): void {
    const updated = this.activeGstRecord();
    updated.gstStatus = updated.gstin.trim() ? 'Recorded' : 'Missing';
    updated.billingStatus = updated.gstin.trim() && updated.addressLine1.trim() ? 'Active' : 'Incomplete';
    this.gstRecords.update((list) => list.map((item) => (item.id === updated.id ? { ...updated } : item)));
    this.gstEditMode.set(false);
    this.showToast(`Updated GST details for ${updated.businessName}.`);
  }

  saveNewCustomer(): void {
    if (!this.newCustomer.name.trim() || !this.newCustomer.mobile.trim()) {
      this.showToast('Please enter required Customer name and Mobile number.');
      return;
    }

    const newId = `CUS-${1021 + this.customerList().length}`;
    const created: CustomerRecord = {
      id: newId,
      name: this.newCustomer.name.trim(),
      type: this.newCustomer.type === 'B2B' ? 'B2B / HORECA' : this.newCustomer.type,
      mobile: this.newCustomer.mobile.trim(),
      regDate: 'Just now',
      status: 'Active',
      gstStatus: this.newCustomer.gstin.trim() ? 'GST Recorded' : this.newCustomer.type === 'Individual' ? 'Not Applicable' : 'GST Missing',
      warehouse: (this.newCustomer.preferredWarehouse === 'None' ? 'Ooty' : this.newCustomer.preferredWarehouse) as CustomerRecord['warehouse'],
      totalOrders: 0,
      lastPurchase: '—',
    };

    this.customerList.update((list) => [created, ...list]);
    this.recentCustomers.update((list) => [created, ...list.slice(0, 9)]);

    this.newCustomer = {
      name: '',
      mobile: '',
      email: '',
      type: 'B2B',
      addressLine1: '',
      addressLine2: '',
      city: '',
      state: '',
      pinCode: '',
      businessName: '',
      businessType: '',
      gstin: '',
      businessAddress1: '',
      businessCity: '',
      businessState: '',
      businessPin: '',
      preferredWarehouse: 'None',
    };

    this.showToast(`Customer ${created.name} (${newId}) created successfully.`);
    this.navigateTo('customer_list');
  }

  getCustomerTypeClass(t: string): string {
    if (t === 'Individual') return 't-individual';
    if (t === 'Business' || t === 'B2B / HORECA') return 't-business';
    if (t === 'HORECA') return 't-horeca';
    if (t === 'B2B') return 't-b2b';
    if (t === 'Retailer') return 't-retailer';
    return 't-distributor';
  }

  getCustomerStatusClass(s: string): string {
    if (s === 'Active') return 'status-active';
    if (s === 'Pending Verification') return 'status-pending';
    return 'status-blocked';
  }

  getGstInlineClass(gst: string): string {
    if (gst === 'GST Recorded') return 'gst-ok';
    if (gst === 'GST Missing') return 'gst-warn';
    return 'gst-na';
  }

  getGstInlineIcon(gst: string): string {
    if (gst === 'GST Recorded') return 'check_circle';
    if (gst === 'GST Missing') return 'warning';
    return 'block';
  }
}
