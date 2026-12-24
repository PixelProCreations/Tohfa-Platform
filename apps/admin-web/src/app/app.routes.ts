import type { CanDeactivateFn, Routes } from '@angular/router';
import { authGuard, guestGuard, mutationGuard, permissionGuard } from './core/permission.guard';

/**
 * Asks before leaving an edit screen with unsaved changes. Typed structurally so the lazily loaded
 * component is not pulled into the main bundle.
 */
const unsavedChangesGuard: CanDeactivateFn<{ canLeave(): boolean }> = (component) =>
  component?.canLeave() ?? true;

export interface NavRoute {
  path: string;
  label: string;
  permission: string;
  icon?: string;
  badge?: string;
}

/** Drives both the router and the sidebar. Add a screen here, once. */
export const NAV: readonly NavRoute[] = [
  { path: 'dashboard', label: 'Dashboard', permission: 'auth.principal.view_own', icon: 'dashboard' },
  { path: 'approvals', label: 'Approvals Inbox', permission: 'farmer.application.list_pending', icon: 'inbox', badge: '7' },
  { path: 'farmers', label: 'Farmers Management', permission: 'farmer.application.list_pending', icon: 'groups' },
  { path: 'listings', label: 'Produce & Crop', permission: 'listing.queue.view_pending', icon: 'agriculture' },
  { path: 'audits', label: 'Audit Management', permission: 'audit.view', icon: 'fact_check' },
  { path: 'inputs-pest', label: 'Inputs & Pest Management', permission: 'auth.principal.view_own', icon: 'pest_control' },
  { path: 'pricing', label: 'Market & Pricing', permission: 'pricing.fair_price.view', icon: 'currency_rupee' },
  { path: 'purchases', label: 'Purchase & Sales Management', permission: 'inventory.goods_receipt.record', icon: 'shopping_cart' },
  { path: 'inventory', label: 'Inventory & Warehouse', permission: 'inventory.stock_ledger.view_own', icon: 'warehouse' },
  { path: 'customers', label: 'Customers Management', permission: 'customer.list.view', icon: 'groups' },
  { path: 'payouts', label: 'Accounts & Finance', permission: 'payout.dues.view', icon: 'account_balance_wallet' },
  { path: 'workforce', label: 'Workforce & Staff', permission: 'wallet.cash_topup.process', icon: 'badge' },
  { path: 'community', label: 'Community & Knowledge Management', permission: 'farmer.learning.view', icon: 'menu_book' },
  { path: 'zones', label: 'Zone Management', permission: 'zone.view', icon: 'location_on' },
  { path: 'reports', label: 'Notifications & Reports', permission: 'notification.own.view', icon: 'notifications' },
  { path: 'settings', label: 'Settings', permission: 'auth.principal.view_own', icon: 'settings' },
];

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: async () =>
      (await import('./features/auth/login.component')).LoginComponent,
  },

  {
    path: '',
    canActivate: [authGuard],
    loadComponent: async () =>
      (await import('./layout/shell.component')).ShellComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'dashboard' },

      {
        path: 'dashboard',
        canActivate: [permissionGuard('auth.principal.view_own')],
        loadComponent: async () =>
          (await import('./features/dashboard/dashboard.component')).DashboardComponent,
      },

      {
        path: 'alert-thresholds',
        canActivate: [permissionGuard('auth.principal.view_own')],
        loadComponent: async () =>
          (await import('./features/alert-thresholds/alert-thresholds.component'))
            .AlertThresholdsComponent,
      },

      {
        path: 'approvals',
        canActivate: [permissionGuard('farmer.application.list_pending')],
        loadComponent: async () =>
          (await import('./features/approvals/approvals-inbox.component'))
            .ApprovalsInboxComponent,
      },

      {
        path: 'approvals/:id',
        canActivate: [permissionGuard('farmer.application.list_pending')],
        loadComponent: async () =>
          (await import('./features/approvals/approval-payout-detail.component'))
            .ApprovalPayoutDetailComponent,
      },

      {
        // Farmer Directory (SA-M3-S01). Guarded by the list endpoint's own permission; every
        // role holding the nav item's farmer.application.list_pending also holds this one.
        path: 'farmers',
        canActivate: [permissionGuard('farmer.profile.view_all')],
        loadComponent: async () =>
          (await import('./features/farmers/farmer-directory.component')).FarmerDirectoryComponent,
      },

      {
        path: 'farmer-applications',
        canActivate: [permissionGuard('farmer.application.list_pending')],
        loadComponent: async () =>
          (await import('./features/farmer-applications/farmer-applications-list.component'))
            .FarmerApplicationsListComponent,
      },

      {
        path: 'farmer-applications/:id',
        canActivate: [permissionGuard('farmer.application.view')],
        loadComponent: async () =>
          (await import('./features/farmer-applications/farmer-application-detail.component'))
            .FarmerApplicationDetailComponent,
      },

      {
        // Add Warehouse Profile wizard. rbac.json has no warehouse-create code (BR-23b: no endpoint
        // creates one), so it is guarded like the Inventory dashboard's "Add Warehouse" link.
        path: 'warehouses/new',
        canActivate: [permissionGuard('warehouse.capacity.set')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-add.component')).WarehouseAddComponent,
      },

      {
        // Edit Warehouse (designs 16–19): one shell, one tab per child route, so switching tabs
        // keeps the shared draft. Guarded by PATCH /warehouses/{id}'s x-permission; the leave guard
        // asks before discarding unsaved edits (only leaving the shell triggers it, not a tab change).
        path: 'warehouses/:id/edit',
        canActivate: [mutationGuard('warehouse.profile.edit')],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-edit.component')).WarehouseEditComponent,
        children: [
          {
            path: '',
            pathMatch: 'full',
            data: { tab: 'details' },
            loadComponent: async () =>
              (await import('./features/warehouses/warehouse-edit-details.component')).WarehouseEditDetailsComponent,
          },
          {
            path: 'contact',
            data: { tab: 'contact' },
            loadComponent: async () =>
              (await import('./features/warehouses/warehouse-edit-contact.component')).WarehouseEditContactComponent,
          },
          {
            path: 'storage',
            data: { tab: 'storage' },
            loadComponent: async () =>
              (await import('./features/warehouses/warehouse-edit-storage.component')).WarehouseEditStorageComponent,
          },
          {
            path: 'operations',
            data: { tab: 'operations' },
            loadComponent: async () =>
              (await import('./features/warehouses/warehouse-edit-operations.component')).WarehouseEditOperationsComponent,
          },
        ],
      },

      {
        path: 'warehouses',
        canActivate: [permissionGuard('warehouse.all.view')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouses.component')).WarehousesComponent,
      },

      // Warehouse view screens. Declared after `warehouses/new` so "new" is never read as an id;
      // each is guarded by its main GET endpoint's x-permission.
      {
        path: 'warehouses/:id',
        canActivate: [permissionGuard('warehouse.own.view')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-profile.component')).WarehouseProfileComponent,
      },
      {
        path: 'warehouses/:id/operating',
        canActivate: [permissionGuard('warehouse.own.view')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-operating.component')).WarehouseOperatingComponent,
      },
      {
        path: 'warehouses/:id/storage',
        canActivate: [permissionGuard('inventory.batch.view')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-storage.component')).WarehouseStorageComponent,
      },
      {
        // Read-only Warehouse Contact, designed without a reference image; guarded like the profile.
        path: 'warehouses/:id/contact',
        canActivate: [permissionGuard('warehouse.own.view')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-contact.component')).WarehouseContactComponent,
      },
      {
        // Designed without a reference image (BR-105 has no screen); read-only.
        path: 'warehouses/:id/documents',
        canActivate: [permissionGuard('warehouse.document.view')],
        loadComponent: async () =>
          (await import('./features/warehouses/warehouse-documents.component')).WarehouseDocumentsComponent,
      },

      {
        path: 'pricing',
        canActivate: [permissionGuard('pricing.fair_price.view')],
        loadComponent: async () =>
          (await import('./features/pricing/pricing-shell.component')).PricingShellComponent,
      },

      {
        path: 'listings',
        canActivate: [permissionGuard('listing.queue.view_pending')],
        loadComponent: async () =>
          (await import('./features/listings/listings-queue.component')).ListingsQueueComponent,
      },

      {
        path: 'produce-crops',
        canActivate: [permissionGuard('listing.queue.view_pending')],
        loadComponent: async () =>
          (await import('./features/listings/listings-queue.component')).ListingsQueueComponent,
      },

      {
        path: 'produce-crop',
        canActivate: [permissionGuard('listing.queue.view_pending')],
        loadComponent: async () =>
          (await import('./features/listings/listings-queue.component')).ListingsQueueComponent,
      },

      {
        path: 'goods-receipts',
        canActivate: [permissionGuard('inventory.goods_receipt.record')],
        loadComponent: async () =>
          (await import('./features/goods-receipt/goods-receipt-list.component'))
            .GoodsReceiptListComponent,
      },

      {
        path: 'purchases',
        canActivate: [permissionGuard('inventory.goods_receipt.record')],
        loadComponent: async () =>
          (await import('./features/purchase-sales/purchase-sales.component'))
            .PurchaseSalesComponent,
      },

      {
        // Verification & Compliance list (UI only, placeholder data). Declared before `farmers/:id`.
        path: 'farmers/verification-compliance',
        canActivate: [permissionGuard('farmer.profile.view_all')],
        loadComponent: async () =>
          (await import('./features/farmer-compliance/farmer-compliance.component')).FarmerComplianceComponent,
      },

      {
        // Farmer Ratings list (UI only, placeholder data). Declared before `farmers/:id`.
        path: 'farmers/ratings',
        canActivate: [permissionGuard('farmer.rating.view')],
        loadComponent: async () =>
          (await import('./features/farmer-ratings-list/farmer-ratings-list.component')).FarmerRatingsListComponent,
      },

      {
        // Farm Records list (UI only, placeholder data). Declared before `farmers/:id` so
        // "farm-records" is never read as an id; guarded like the Farmer Directory it is reached from.
        path: 'farmers/farm-records',
        canActivate: [permissionGuard('farmer.profile.view_all')],
        loadComponent: async () =>
          (await import('./features/farm-records/farm-records-list.component')).FarmRecordsListComponent,
      },

      {
        // Add Farm Records (UI only — nothing is stored). Each tab's form confirms unsaved changes on
        // its own Cancel / Back; the forms are separate components, so the shell has no canLeave().
        path: 'farmers/farm-records/new',
        canActivate: [permissionGuard('farmer.profile.view_all')],
        loadComponent: async () =>
          (await import('./features/farm-records/farm-records-add.component')).FarmRecordsAddComponent,
      },

      {
        // Add Farmer Profile (SA-M3-S02d). Declared before `farmers/:id` so "new" is never read as
        // an id. Guarded by POST /admin/farmers's own permission (rbac.json has no separate create
        // code); the leave guard asks before discarding the draft.
        path: 'farmers/new',
        canActivate: [permissionGuard('farmer.profile.edit')],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: async () =>
          (await import('./features/farmers/farmer-add.component')).FarmerAddComponent,
      },

      {
        path: 'farmers/:id/rating',
        canActivate: [permissionGuard('farmer.rating.view')],
        loadComponent: async () =>
          (await import('./features/farm-rating/farm-rating-detail.component'))
            .FarmRatingDetailComponent,
      },

      {
        // Bank Account Details (static demo data), opened from the Payout tab's account card.
        // Declared before `farmers/:id`; the extra segment already keeps it from being shadowed.
        path: 'farmers/:id/bank-account',
        canActivate: [permissionGuard('farmer.profile.view_all')],
        loadComponent: async () =>
          (await import('./features/farmers/farmer-bank-account.component')).FarmerBankAccountComponent,
      },

      {
        // Edit Farmer Profile (SA-M3-S02a). Guarded by PATCH /admin/farmers/{id}'s own permission;
        // the leave guard asks before discarding unsaved edits.
        path: 'farmers/:id/edit',
        canActivate: [permissionGuard('farmer.profile.edit')],
        canDeactivate: [unsavedChangesGuard],
        loadComponent: async () =>
          (await import('./features/farmers/farmer-edit.component')).FarmerEditComponent,
      },

      {
        // Farmer Details. Declared after `farmers/:id/rating` so the more specific path is
        // tried first; guarded by GET /admin/farmers/{id}'s own permission.
        path: 'farmers/:id',
        canActivate: [permissionGuard('farmer.profile.view_all')],
        loadComponent: async () =>
          (await import('./features/farmers/farmer-detail.component')).FarmerDetailComponent,
      },

      {
        // Inventory & Warehouse dashboard (KPIs, warehouse comparison, stock items, quick links).
        path: 'inventory',
        canActivate: [permissionGuard('inventory.stock_ledger.view_own')],
        loadComponent: async () =>
          (await import('./features/inventory/inventory-dashboard.component'))
            .InventoryDashboardComponent,
      },

      {
        // Stock ledger / batches / allocations tabs, reached from the dashboard's quick links.
        path: 'inventory/stock',
        canActivate: [permissionGuard('inventory.stock_ledger.view_own')],
        loadComponent: async () =>
          (await import('./features/inventory/inventory-shell.component'))
            .InventoryShellComponent,
      },

      {
        // Stock Physical Count & Adjustment, opened from the Verify tab (same permission). Mock data.
        path: 'inventory/stock/count',
        canActivate: [permissionGuard('inventory.stock_verification.perform')],
        loadComponent: async () =>
          (await import('./features/inventory/stock-physical-count.component'))
            .StockPhysicalCountComponent,
      },

      {
        // Stock Overview: one product across all four warehouses (dashboard quick link). Mock data.
        path: 'inventory/overview',
        canActivate: [permissionGuard('inventory.batch.view')],
        loadComponent: async () =>
          (await import('./features/inventory/stock-overview.component'))
            .StockOverviewComponent,
      },

      {
        // Warehouse Capacity (dashboard quick link "View Capacity"). Mock data.
        path: 'inventory/capacity',
        canActivate: [permissionGuard('warehouse.all.view')],
        loadComponent: async () =>
          (await import('./features/inventory/warehouse-capacity.component'))
            .WarehouseCapacityComponent,
      },

      {
        // Storage Locations (dashboard quick link; Warehouse Capacity "View"). Mock data.
        path: 'inventory/storage-locations',
        canActivate: [permissionGuard('inventory.batch.view')],
        loadComponent: async () =>
          (await import('./features/inventory/storage-locations.component'))
            .StorageLocationsComponent,
      },

      {
        // Crop detail, reached from a dashboard Stock Items row or Stock Alert.
        path: 'inventory/crops/:cropId',
        canActivate: [permissionGuard('inventory.batch.view')],
        loadComponent: async () =>
          (await import('./features/inventory/crop-detail.component'))
            .CropDetailComponent,
      },

      {
        path: 'inventory/batches/:id',
        canActivate: [permissionGuard('inventory.batch.view')],
        loadComponent: async () =>
          (await import('./features/inventory/batch-detail.component'))
            .BatchDetailComponent,
      },

      {
        // Inter-Warehouse Transfer list (design 22), reached from the inventory dashboard's quick link.
        path: 'transfers',
        canActivate: [permissionGuard('transfer.inter_warehouse.view')],
        loadComponent: async () =>
          (await import('./features/transfers/transfers-list.component')).TransfersListComponent,
      },
      {
        // Create Transfer (design 23). Declared before `transfers/:id` so "new" is never read as an
        // id; BR-26: only Super Admin and Main Warehouse Admin may initiate.
        path: 'transfers/new',
        canActivate: [mutationGuard('transfer.inter_warehouse.initiate')],
        loadComponent: async () =>
          (await import('./features/transfers/transfer-create.component')).TransferCreateComponent,
      },
      {
        // Transfer detail (design 24).
        path: 'transfers/:id',
        canActivate: [permissionGuard('transfer.inter_warehouse.view')],
        loadComponent: async () =>
          (await import('./features/transfers/transfer-detail.component')).TransferDetailComponent,
      },

      {
        // Reserve & Allocation opens the inventory shell on its Allocation tab ("Stock Allocation").
        path: 'allocations',
        canActivate: [permissionGuard('allocation.dashboard.view')],
        data: { tab: 'allocation' },
        loadComponent: async () =>
          (await import('./features/inventory/inventory-shell.component'))
            .InventoryShellComponent,
      },

      {
        // Set Channel Split, from the Stock Allocation edit pencil (BR-12: Super Admin only).
        path: 'allocations/split',
        canActivate: [mutationGuard('allocation.channel_percentage.set')],
        loadComponent: async () =>
          (await import('./features/inventory/allocation-split.component'))
            .AllocationSplitComponent,
      },

      {
        // Adjust by Produce; its config reads share the x-permission of /admin/allocation-config.
        path: 'allocations/split/produce',
        canActivate: [mutationGuard('allocation.channel_percentage.set')],
        loadComponent: async () =>
          (await import('./features/inventory/allocation-produce.component'))
            .AllocationProduceComponent,
      },

      {
        // Override Split for one produce + grade (BR-166).
        path: 'allocations/split/produce/:cropId/override',
        canActivate: [mutationGuard('allocation.channel_percentage.set')],
        loadComponent: async () =>
          (await import('./features/inventory/allocation-override.component'))
            .AllocationOverrideComponent,
      },

      {
        path: 'fulfilment',
        canActivate: [permissionGuard('order.list.view_all')],
        loadComponent: async () =>
          (await import('./features/fulfilment/fulfilment.component'))
            .FulfilmentComponent,
      },

      {
        path: 'payouts',
        canActivate: [permissionGuard('payout.dues.view')],
        loadComponent: async () =>
          (await import('./features/payouts/accounts-finance-dashboard.component'))
            .AccountsFinanceDashboardComponent,
      },

      {
        path: 'payouts/dues',
        canActivate: [permissionGuard('payout.dues.view')],
        loadComponent: async () =>
          (await import('./features/payouts/payouts.component')).PayoutsComponent,
      },
      // Single-payout lifecycle (designs 37, 38, 44–56, 64; MOCK DATA). Reads use GET
      // /admin/payouts/{id}'s `payout.view`; the actions inside are gated per BR-31 and by
      // `payout.farmer.initiate` (rbac.json has no process / settle / reject codes: spec gap).
      {
        path: 'payouts/request/:id/review',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-review.component')).PayoutReviewComponent,
      },
      {
        path: 'payouts/request/:id',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-request-details.component')).PayoutRequestDetailsComponent,
      },
      {
        path: 'payouts/request/:id/pay',
        canActivate: [mutationGuard('payout.farmer.initiate')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-individual-payment.component')).PayoutIndividualPaymentComponent,
      },
      {
        path: 'payouts/request/:id/failure',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-failure.component')).PayoutFailureComponent,
      },
      {
        path: 'payouts/request/:id/processing',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-processing.component')).PayoutProcessingComponent,
      },
      {
        path: 'payouts/request/:id/settlement',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-settlement.component')).PayoutSettlementComponent,
      },
      {
        path: 'payouts/request/:id/settled',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-settled.component')).PayoutSettledComponent,
      },
      {
        path: 'payouts/request/:id/settlement-details',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-requests/payout-settlement-details.component')).PayoutSettlementDetailsComponent,
      },
      // Payout batches (designs 39–43, 58–60; MOCK DATA). rbac.json has no batch codes (spec gap):
      // the wizard uses `payout.farmer.initiate`, the read screens `payout.view`. The literal
      // 'payouts/batches/new…' paths must stay before 'payouts/batches/:id'.
      {
        path: 'payouts/batches/new',
        canActivate: [mutationGuard('payout.farmer.initiate')],
        loadComponent: async () =>
          (await import('./features/payout-batches/batch-create.component')).BatchCreateComponent,
      },
      {
        path: 'payouts/batches/new/review',
        canActivate: [mutationGuard('payout.farmer.initiate')],
        loadComponent: async () =>
          (await import('./features/payout-batches/batch-review.component')).BatchReviewComponent,
      },
      {
        path: 'payouts/batches/new/submitted',
        canActivate: [mutationGuard('payout.farmer.initiate')],
        loadComponent: async () =>
          (await import('./features/payout-batches/batch-submitted.component')).BatchSubmittedComponent,
      },
      {
        path: 'payouts/batches/new/processing',
        canActivate: [mutationGuard('payout.farmer.initiate')],
        loadComponent: async () =>
          (await import('./features/payout-batches/batch-processing.component')).BatchProcessingComponent,
      },
      {
        path: 'payouts/batches/new/completed',
        canActivate: [mutationGuard('payout.farmer.initiate')],
        loadComponent: async () =>
          (await import('./features/payout-batches/batch-completed.component')).BatchCompletedComponent,
      },
      {
        path: 'payouts/batches',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-batches/payout-list.component')).PayoutListComponent,
      },
      {
        path: 'payouts/batches/:id',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-batches/batch-detail.component')).BatchDetailComponent,
      },
      {
        path: 'payouts/transactions',
        canActivate: [permissionGuard('payout.view')],
        loadComponent: async () =>
          (await import('./features/payout-batches/payout-transactions.component')).PayoutTransactionsComponent,
      },

      // Package E (mock data): invoices (design 33) and returns (designs 35, 34).
      {
        path: 'finance/invoices',
        canActivate: [permissionGuard('invoice.view_own')],
        loadComponent: async () =>
          (await import('./features/invoices/invoices-list.component')).InvoicesListComponent,
      },
      {
        path: 'finance/returns',
        canActivate: [permissionGuard('rma.request.process')],
        loadComponent: async () =>
          (await import('./features/returns/returns-list.component')).ReturnsListComponent,
      },
      {
        path: 'finance/returns/:id',
        canActivate: [permissionGuard('rma.request.process')],
        loadComponent: async () =>
          (await import('./features/returns/return-detail.component')).ReturnDetailComponent,
      },

      // Package D (mock data): P&L (designs 32 / 67, tab in ?tab=), sales income (36), revenue (68),
      // expenses (69, modal 31) and expense detail (70).
      {
        path: 'finance/pnl',
        canActivate: [permissionGuard('finance.pnl.view')],
        loadComponent: async () =>
          (await import('./features/finance-reports/pnl.component')).PnlComponent,
      },
      {
        path: 'finance/sales-income',
        canActivate: [permissionGuard('finance.sales_income.view')],
        loadComponent: async () =>
          (await import('./features/finance-reports/sales-income.component')).SalesIncomeComponent,
      },
      {
        // GET /admin/finance/revenue is guarded by finance.sales_income.view (no revenue code exists).
        path: 'finance/revenue',
        canActivate: [permissionGuard('finance.sales_income.view')],
        loadComponent: async () =>
          (await import('./features/finance-reports/revenue.component')).RevenueComponent,
      },
      {
        // finance.expense.log guards the expense reads too (openapi: a deliberate stretch, no read code).
        path: 'finance/expenses',
        canActivate: [permissionGuard('finance.expense.log')],
        loadComponent: async () =>
          (await import('./features/expenses/expenses-list.component')).ExpensesListComponent,
      },
      {
        path: 'finance/expenses/new',
        canActivate: [mutationGuard('finance.expense.log')],
        loadComponent: async () =>
          (await import('./features/expenses/expense-add.component')).ExpenseAddComponent,
      },
      {
        path: 'finance/expenses/:id',
        canActivate: [permissionGuard('finance.expense.log')],
        loadComponent: async () =>
          (await import('./features/expenses/expense-detail.component')).ExpenseDetailComponent,
      },

      {
        path: 'workforce',
        canActivate: [permissionGuard('wallet.cash_topup.process')],
        data: { title: 'Workforce & Staff' },
        loadComponent: async () =>
          (await import('./features/workforce/workforce-staff.component')).WorkforceStaffComponent,
      },

      {
        path: 'wallet/cash-topup',
        canActivate: [permissionGuard('wallet.cash_topup.process')],
        loadComponent: async () =>
          (await import('./features/wallet/cash-topup.component')).CashTopupComponent,
      },

      // Accounts & Finance → Customer's Wallet (designs 66, 65, 63) and Payment methods (62 + modal 61).
      // MOCK DATA screens; see customer-wallet.service.ts / payment-methods.service.ts.
      {
        path: 'wallet/customers',
        canActivate: [permissionGuard('customer.wallet.view')],
        loadComponent: async () =>
          (await import('./features/customer-wallet/customer-wallet-list.component')).CustomerWalletListComponent,
      },
      {
        path: 'wallet/customers/:id',
        canActivate: [permissionGuard('customer.wallet.view')],
        loadComponent: async () =>
          (await import('./features/customer-wallet/customer-wallet-detail.component')).CustomerWalletDetailComponent,
      },
      {
        path: 'wallet/customers/:id/deduct',
        canActivate: [mutationGuard('wallet.manual_credit_debit')],
        loadComponent: async () =>
          (await import('./features/customer-wallet/customer-wallet-deduct.component')).CustomerWalletDeductComponent,
      },
      {
        path: 'payments/methods',
        canActivate: [permissionGuard('payment.method.configure')],
        loadComponent: async () =>
          (await import('./features/payment-methods/payment-methods.component')).PaymentMethodsComponent,
      },

      {
        path: 'inputs-pest',
        canActivate: [permissionGuard('auth.principal.view_own')],
        data: { title: 'Inputs & Pest Management' },
        loadComponent: async () =>
          (await import('./features/inputs-pest/inputs-pest.component')).InputsPestComponent,
      },

      {
        path: 'audits',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-dashboard.component')).AuditDashboardComponent,
      },
      {
        path: 'audits/schedule',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-schedule-list.component')).AuditScheduleListComponent,
      },
      // The literal audit paths below must stay before 'audits/:id' (and 'audits/reports/history'
      // before 'audits/reports/:id') so they are not captured as ids.
      {
        path: 'audits/history',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-history.component')).AuditHistoryComponent,
      },
      {
        path: 'audits/reports',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-reports-config.component')).AuditReportsConfigComponent,
      },
      {
        path: 'audits/reports/history',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-report-history.component')).AuditReportHistoryComponent,
      },
      {
        path: 'audits/reports/:id',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-report-details.component')).AuditReportDetailsComponent,
      },
      {
        path: 'audits/:id',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-detail.component')).AuditDetailComponent,
      },
      {
        path: 'audits/:id/findings',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-findings.component')).AuditFindingsComponent,
      },
      {
        path: 'audits/:id/inspection',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-inspection.component')).AuditInspectionComponent,
      },
      {
        path: 'audits/:id/inspection/step/1',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-1-contact.component')).AuditStep1ContactComponent,
      },
      {
        path: 'audits/:id/inspection/step/2',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-2-fmb-land.component')).AuditStep2FmbLandComponent,
      },
      {
        path: 'audits/:id/inspection/step/3',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-3-farm-details.component')).AuditStep3FarmDetailsComponent,
      },
      {
        path: 'audits/:id/inspection/step/4',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-4-certification.component')).AuditStep4CertificationComponent,
      },
      {
        path: 'audits/:id/inspection/step/5',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-5-soil.component')).AuditStep5SoilComponent,
      },
      {
        path: 'audits/:id/inspection/step/6',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-6-water.component')).AuditStep6WaterComponent,
      },
      {
        path: 'audits/:id/inspection/step/7',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-7-practices.component')).AuditStep7PracticesComponent,
      },
      {
        path: 'audits/:id/inspection/step/8',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-8-documents.component')).AuditStep8DocumentsComponent,
      },
      {
        path: 'audits/:id/inspection/step/9',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-9-assessment.component')).AuditStep9AssessmentComponent,
      },
      {
        path: 'audits/:id/inspection/step/10',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-10-schedule.component')).AuditStep10ScheduleComponent,
      },
      {
        path: 'audits/:id/inspection/step/11',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-11-external.component')).AuditStep11ExternalComponent,
      },
      {
        path: 'audits/:id/inspection/step/12',
        canActivate: [permissionGuard('audit.view')],
        loadComponent: async () =>
          (await import('./features/audits/audit-step-12-rating.component')).AuditStep12RatingComponent,
      },


      {
        path: 'customers',
        canActivate: [permissionGuard('customer.list.view')],
        data: { title: 'Customers Management' },
        loadComponent: async () =>
          (await import('./features/customers/customers-management.component')).CustomersManagementComponent,
      },
      {
        path: 'community',
        canActivate: [permissionGuard('farmer.learning.view')],
        data: { title: 'Community & Knowledge Management' },
        loadComponent: async () =>
          (await import('./features/community/community-knowledge.component')).CommunityKnowledgeComponent,
      },

      {
        path: 'zones',
        canActivate: [permissionGuard('zone.view')],
        data: { title: 'Zone Management' },
        loadComponent: async () =>
          (await import('./features/zones/zone-management.component')).ZoneManagementComponent,
      },

  // Notifications (Super Admin mobile NotificationsFlow): list -> detail, list -> system messages.
  // 'system-messages' must stay before ':id' so it is not captured as an id.
  {
    path: 'notifications',
    canActivate: [permissionGuard('notification.own.view')],
    data: { title: 'Notifications' },
    loadComponent: async () => (await import('./features/notifications/notifications.component')).NotificationsComponent,
  },
  {
    path: 'notifications/system-messages',
    canActivate: [permissionGuard('notification.own.view')],
    data: { title: 'System Messages' },
    loadComponent: async () => (await import('./features/notifications/system-messages.component')).SystemMessagesComponent,
  },
  // Assigned Tasks (the phone's row under System Messages; mobile TaskActionCenter / TaskDetail).
  // Declared before ':id' so 'tasks' is not captured as a notification id.
  {
    path: 'notifications/tasks',
    canActivate: [permissionGuard('task.own.view')],
    data: { title: 'Assigned Tasks' },
    loadComponent: async () => (await import('./features/notifications/tasks-list.component')).TasksListComponent,
  },
  {
    path: 'notifications/tasks/:itemKey',
    canActivate: [permissionGuard('task.own.view')],
    data: { title: 'Task Details' },
    loadComponent: async () => (await import('./features/notifications/task-detail.component')).TaskDetailComponent,
  },
  {
    path: 'notifications/:id',
    canActivate: [permissionGuard('notification.own.view')],
    data: { title: 'Notification Detail' },
    loadComponent: async () => (await import('./features/notifications/notification-detail.component')).NotificationDetailComponent,
  },

  {
    path: 'reports',
    canActivate: [permissionGuard('notification.own.view')],
    data: { title: 'Notifications & Reports' },
    loadComponent: async () =>
      (await import('./features/reports/notifications-reports.component')).NotificationsReportsComponent,
  },

  {
    path: 'settings',
    // GET /auth/me is the floor every Settings screen stands on; each inner view is gated again by
    // the permission its own endpoint needs (features/settings/settings.logic canOpenSettingsView).
    canActivate: [permissionGuard('auth.principal.view_own')],
    data: { title: 'Settings & Profile' },
    loadComponent: async () => (await import('./features/settings/settings.component')).SettingsComponent,
  },

  {
    path: 'work-queue',
    canActivate: [permissionGuard('auth.principal.view_own')],
    loadComponent: async () =>
      (await import('./features/dashboard/dashboard.component')).DashboardComponent,
  },

  {
    path: 'forbidden',
    loadComponent: async () =>
      (await import('./layout/shell.component')).ForbiddenComponent,
  },
],
  },

{ path: '**', redirectTo: '' },
];
