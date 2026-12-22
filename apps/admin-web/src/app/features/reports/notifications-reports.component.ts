import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, type OnDestroy, type OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { TohfaKpiCardComponent } from '../../shared/tohfa-kpi-card.component';
import { TohfaSectionCardComponent } from '../../shared/tohfa-section-card.component';

type NrView = 'notifications' | 'reports' | 'export_report' | 'view_report';
type NotifCategory = 'Orders' | 'Inventory' | 'Receiving' | 'Finance' | 'Returns' | 'Audit' | 'System';
type ExportFormat = 'Excel' | 'CSV' | 'PDF';

interface InventoryStockRow {
  sno: number;
  product: string;
  category: string;
  batchNo: string;
  warehouse: string;
  openingStock: string;
  stockReceived: string;
  stockIssued: string;
  status: 'In Stock' | 'Low Stock' | 'Out of Stock';
}

interface NotificationItem {
  id: string;
  title: string;
  description: string;
  category: NotifCategory;
  timeLabel: string;
  dateBucket: 'Today' | 'Yesterday' | 'Older';
  read: boolean;
  priority: 'High' | 'Normal';
  routePath: string;
  queryParams?: Record<string, string>;
  requiredPermission: string;
}

interface ReportRecord {
  id: string;
  name: string;
  category: string;
  tabKey: string;
  generatedBy: string;
  generatedDate: string;
  format: 'PDF' | 'XLSX' | 'CSV';
  status: 'Ready' | 'Processing';
  requiredPermission: string;
}

interface ExportReportMeta {
  name: string;
  desc: string;
}

@Component({
  selector: 'tohfa-notifications-reports',
  standalone: true,
  imports: [CommonModule, FormsModule, TohfaKpiCardComponent, TohfaSectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './notifications-reports.component.html',
  styleUrls: ['./notifications-reports.component.css'],
})
export class NotificationsReportsComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly rbac = inject(RbacService);
  private querySub?: Subscription | undefined;
  private genTimer?: ReturnType<typeof setInterval> | undefined;

  // Reactive RBAC gates (driven by RbacService activeRoles signal)
  readonly canViewNotifications = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.can('notification.own.view');
  });
  readonly canMarkRead = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.can('notification.own.mark_read');
  });
  readonly canManageNotifPrefs = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.can('notification.own.admin_preferences');
  });
  readonly canViewReports = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.can('report.export.file');
  });
  readonly canExportReports = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.canMutate('report.export.file');
  });
  readonly canScheduleExport = computed(() => {
    this.rbac.activeRoles();
    return this.rbac.canMutate('report.bulk_data_export') || this.rbac.canMutate('report.export.file');
  });

  readonly currentView = signal<NrView>('notifications');
  readonly openMenuId = signal<string | null>(null);
  readonly toastMessage = signal<string | null>(null);
  readonly notifSettingsOpen = signal(false);

  // Notifications state
  readonly notifTabs = ['All', 'Orders', 'Inventory', 'Receiving', 'Finance', 'Returns', 'System'];
  readonly notifTab = signal('All');
  readonly notifSearch = signal('');
  readonly notifCatFilter = signal('All');
  readonly notifStatusFilter = signal('All');
  readonly notifDateFilter = signal('All');
  readonly notifPage = signal(1);
  readonly notifPageSize = 8;

  // Notification preferences
  prefOrders = true;
  prefInventory = true;
  prefAudits = true;
  prefFinance = true;

  // Reports state
  readonly reportTabs = [
    'Overview',
    'Farmers',
    'Produce & Crops',
    'Orders & Sales',
    'Inventory',
    'Finance',
    'Audit & Compliance',
    'Workforce',
  ];
  readonly reportTab = signal('Overview');
  repDateRange = 'Oct 1 - Oct 31, 2026';
  repZoneFilter = 'All';
  repWarehouseFilter = 'All';
  readonly repTypeFilter = signal('All');
  readonly reportPage = signal(1);
  readonly reportPageSize = 5;

  // Export Report Wizard state
  readonly exportReportCatalog: ExportReportMeta[] = [
    { name: 'Farmer Report', desc: 'Complete farmer registry, cluster assignments, and active farm profiles.' },
    { name: 'Sales Report', desc: 'Direct market and wholesale revenue totals across collection centers.' },
    { name: 'Farmer Purchase Report', desc: 'Farm-gate procurement quantities, grading splits, and payout amounts.' },
    { name: 'Customer Report', desc: 'Registered wholesale and B2B customer accounts with GST status.' },
    { name: 'Farmer Delivery Report', desc: 'Scheduled farmer drop-offs, vehicle runs, and weight verifications.' },
    { name: 'Customer Orders Report', desc: 'Fulfilled and pending customer dispatches with channel breakdown.' },
    { name: 'Input & Pest Records', desc: 'Bio-input distributions, pest advisories, and field verification logs.' },
    { name: 'Returns & Refunds Report', desc: 'Damaged lots, customer credit notes, and return resolution metrics.' },
    { name: 'Audit & Compliance', desc: 'NPOP/PGS audit outcomes, non-compliance flags, and overdue follow-ups.' },
    { name: 'Cash Top-Up Report', desc: 'Wallet recharges, admin credits, and customer ledger deposits.' },
    { name: 'Farmer Rating Report', desc: 'Quality consistency scores and reliability ratings across clusters.' },
    { name: 'Expense Report', desc: 'Warehouse operations, logistics fuel, and seasonal handling costs.' },
    { name: 'Revenue Report', desc: 'Gross margin, net realizations, and zone-wise sales breakdown.' },
    { name: 'Inventory Report', desc: 'Stock levels, movements, and inventory details across warehouses.' },
    { name: 'Purchase Dues & Farmer Payout Report', desc: 'Pending farmer settlements, approved payouts, and UTR references.' },
    { name: 'Stock Movement Report', desc: 'Inbound lots, cold-storage transfers, and outbound dispatch ledger.' },
    { name: 'Daily Cash & Reconciliation Report', desc: 'Daily opening cash, counter sales, and bank deposit reconciliation.' },
    { name: 'Stock Aging Report', desc: 'Batch freshness windows and shelf-life priority alerts.' },
    { name: 'Staff Attendance Report', desc: 'Warehouse staff & driver shift attendance, check-ins, and corrections.' },
    { name: 'Receiving Report', desc: 'Gate pass intake logs, QC pass rates, and net accepted weight.' },
    { name: 'Daily / Monthly Summary', desc: 'Executive operational roll-up of orders, procurement, and finance.' },
    { name: 'Warehouse Transfer Report', desc: 'Inter-warehouse transfer manifests and transit reconciliation.' },
    { name: 'Product Quality & Grading Report', desc: 'Grade A/B/C distribution across tomato, carrot, potato, and garlic.' },
  ];

  readonly selectedExportReport = signal('Inventory Report');
  readonly exportWarehouse = signal('Coonoor Warehouse');
  exportFromDate = '01 Sep 2026';
  exportToDate = '25 Sep 2026';
  readonly exportPeriodPreset = signal('This Month');
  readonly exportFormat = signal<ExportFormat>('Excel');
  readonly exportChannel = signal('All');
  readonly exportStatusFilter = signal('All');
  readonly exportCategory = signal('All Categories');
  readonly exportFullReviewMode = signal(false);
  readonly exportDeliveryMode = signal<'now' | 'schedule'>('now');
  scheduleFrequency = 'Weekly';
  scheduleDay = 'Monday';
  scheduleTime = '09:00 AM';

  // Generating Report Modal
  readonly generatingModalOpen = signal(false);
  readonly genPercent = signal(72);

  // View Report state
  readonly viewReportTab = signal<'data' | 'charts' | 'details'>('data');
  readonly viewReportTitle = signal('Inventory Report');
  readonly viewStockSearch = signal('');
  readonly viewStockStatusFilter = signal('All');
  readonly viewStockPage = signal(1);
  readonly viewStockPageSize = signal(10);

  readonly inventoryStockRows: InventoryStockRow[] = [
    { sno: 1, product: 'Tomato', category: 'Vegetables', batchNo: 'BAT-TOM-0024', warehouse: 'Coonoor', openingStock: '2,400.00', stockReceived: '1,200.00', stockIssued: '960.00', status: 'In Stock' },
    { sno: 2, product: 'Carrot', category: 'Vegetables', batchNo: 'BAT-CAR-0041', warehouse: 'Coonoor', openingStock: '1,800.00', stockReceived: '900.00', stockIssued: '720.00', status: 'In Stock' },
    { sno: 3, product: 'Potato', category: 'Vegetables', batchNo: 'BAT-POT-0078', warehouse: 'Coonoor', openingStock: '3,200.00', stockReceived: '1,600.00', stockIssued: '1,200.00', status: 'In Stock' },
    { sno: 4, product: 'Onion', category: 'Vegetables', batchNo: 'BAT-ONI-0033', warehouse: 'Coonoor', openingStock: '1,500.00', stockReceived: '600.00', stockIssued: '680.00', status: 'In Stock' },
    { sno: 5, product: 'Cabbage', category: 'Vegetables', batchNo: 'BAT-CAB-0081', warehouse: 'Coonoor', openingStock: '950.00', stockReceived: '450.00', stockIssued: '520.00', status: 'Low Stock' },
    { sno: 6, product: 'Beans', category: 'Vegetables', batchNo: 'BAT-BEA-0067', warehouse: 'Coonoor', openingStock: '600.00', stockReceived: '300.00', stockIssued: '420.00', status: 'Low Stock' },
    { sno: 7, product: 'Capsicum', category: 'Vegetables', batchNo: 'BAT-CAP-0052', warehouse: 'Coonoor', openingStock: '720.00', stockReceived: '400.00', stockIssued: '380.00', status: 'In Stock' },
    { sno: 8, product: 'Brinjal', category: 'Vegetables', batchNo: 'BAT-BRI-0084', warehouse: 'Coonoor', openingStock: '1,050.00', stockReceived: '500.00', stockIssued: '720.00', status: 'In Stock' },
    { sno: 9, product: 'Beetroot', category: 'Vegetables', batchNo: 'BAT-BEE-0016', warehouse: 'Coonoor', openingStock: '420.00', stockReceived: '200.00', stockIssued: '300.00', status: 'Low Stock' },
    { sno: 10, product: 'Cucumber', category: 'Vegetables', batchNo: 'BAT-CUL-0099', warehouse: 'Coonoor', openingStock: '1,200.00', stockReceived: '800.00', stockIssued: '650.00', status: 'In Stock' },
    ...Array.from({ length: 18 }, (_, i): InventoryStockRow => {
      const idx = i + 11;
      const crops = ['Ooty Garlic', 'Broccoli', 'Cauliflower', 'Radish', 'Spinach', 'Cardamom'];
      const cats = ['Spices', 'Vegetables', 'Vegetables', 'Vegetables', 'Vegetables', 'Spices'];
      const pick = i % crops.length;
      const statuses: InventoryStockRow['status'][] = ['In Stock', 'In Stock', 'Low Stock', 'In Stock', 'Out of Stock', 'In Stock'];
      return {
        sno: idx,
        product: crops[pick] ?? 'Tomato',
        category: cats[pick] ?? 'Vegetables',
        batchNo: `BAT-NIL-01${String(idx).padStart(2, '0')}`,
        warehouse: i % 2 === 0 ? 'Coonoor' : 'Ooty',
        openingStock: `${800 + i * 45}.00`,
        stockReceived: `${300 + i * 20}.00`,
        stockIssued: `${220 + i * 15}.00`,
        status: statuses[i % statuses.length] ?? 'In Stock',
      };
    }),
  ];

  // Seeded Notifications (24 total) with verified routes & RBAC permission codes
  readonly notifications = signal<NotificationItem[]>([
    {
      id: 'N-01',
      title: 'QC Required',
      description: 'Tomato batch GR-1024 is waiting for quality inspection.',
      category: 'Inventory',
      timeLabel: '10 minutes ago',
      dateBucket: 'Today',
      read: false,
      priority: 'High',
      routePath: '/inventory/stock',
      requiredPermission: 'inventory.stock_ledger.view_own',
    },
    {
      id: 'N-02',
      title: 'New Order',
      description: 'Order #ORD-10245 requires packing.',
      category: 'Orders',
      timeLabel: '5 minutes ago',
      dateBucket: 'Today',
      read: false,
      priority: 'Normal',
      routePath: '/purchases',
      requiredPermission: 'inventory.goods_receipt.record',
    },
    {
      id: 'N-03',
      title: 'Low Stock Alert',
      description: 'Carrot Grade 1 has reached the configured threshold.',
      category: 'Inventory',
      timeLabel: '32 minutes ago',
      dateBucket: 'Today',
      read: false,
      priority: 'High',
      routePath: '/inventory/stock',
      requiredPermission: 'inventory.stock_ledger.view_own',
    },
    {
      id: 'N-04',
      title: 'Cash Top-Up Completed',
      description: '₹2,000 credited to customer wallet.',
      category: 'Finance',
      timeLabel: 'Today · 11:42 AM',
      dateBucket: 'Today',
      read: true,
      priority: 'Normal',
      routePath: '/wallet/cash-topup',
      requiredPermission: 'wallet.cash_topup.process',
    },
    {
      id: 'N-05',
      title: 'New Return Request',
      description: 'Customer reported damaged item on ORD-20260921-006.',
      category: 'Returns',
      timeLabel: 'Yesterday, 2:30 PM',
      dateBucket: 'Yesterday',
      read: true,
      priority: 'Normal',
      routePath: '/finance/returns',
      requiredPermission: 'rma.request.process',
    },
    {
      id: 'N-06',
      title: 'System Message',
      description: 'Warehouse capacity report available for review by MWA.',
      category: 'System',
      timeLabel: '2 days ago',
      dateBucket: 'Older',
      read: true,
      priority: 'Normal',
      routePath: '/reports',
      queryParams: { view: 'reports' },
      requiredPermission: 'report.export.file',
    },
    {
      id: 'N-07',
      title: 'Farmer Audit Scheduled',
      description: 'Audit for Farmer FMR-00124 is scheduled on 18 Nov 2026.',
      category: 'Audit',
      timeLabel: 'Today · 09:30 AM',
      dateBucket: 'Today',
      read: false,
      priority: 'Normal',
      routePath: '/audits',
      requiredPermission: 'audit.view',
    },
    {
      id: 'N-08',
      title: 'Payment Settlement Completed',
      description: 'Settlement of ₹48,750 for 12 farmer(s) has been completed.',
      category: 'Finance',
      timeLabel: 'Yesterday, 4:15 PM',
      dateBucket: 'Yesterday',
      read: true,
      priority: 'Normal',
      routePath: '/payouts/transactions',
      requiredPermission: 'payout.view',
    },
    ...Array.from({ length: 16 }, (_, idx): NotificationItem => {
      const n = idx + 9;
      const defs: Array<{ cat: NotifCategory; route: string; perm: string }> = [
        { cat: 'Receiving', route: '/goods-receipt', perm: 'inventory.goods_receipt.record' },
        { cat: 'Orders', route: '/purchases', perm: 'inventory.goods_receipt.record' },
        { cat: 'Inventory', route: '/inventory', perm: 'inventory.stock_ledger.view_own' },
        { cat: 'Finance', route: '/payouts', perm: 'payout.dues.view' },
        { cat: 'Returns', route: '/finance/returns', perm: 'rma.request.process' },
        { cat: 'System', route: '/settings', perm: 'auth.principal.view_own' },
      ];
      const pick = defs[idx % defs.length] ?? { cat: 'System', route: '/settings', perm: 'auth.principal.view_own' };
      return {
        id: `N-${String(n).padStart(2, '0')}`,
        title: `${pick.cat} Activity #${100 + n}`,
        description: `Operational update logged at Nilgiris hub for ${pick.cat.toLowerCase()} queue.`,
        category: pick.cat,
        timeLabel: idx < 3 ? 'Today · 08:15 AM' : idx < 8 ? 'Yesterday · 5:10 PM' : '3 days ago',
        dateBucket: idx < 3 ? 'Today' : idx < 8 ? 'Yesterday' : 'Older',
        read: n > 10,
        priority: 'Normal',
        routePath: pick.route,
        requiredPermission: pick.perm,
      };
    }),
  ]);

  // Seeded Recent Reports (18 total) with RBAC domain permission codes
  readonly recentReports = signal<ReportRecord[]>([
    {
      id: 'REP-01',
      name: 'Farmer Performance Summary',
      category: 'Farmers',
      tabKey: 'Farmers',
      generatedBy: 'Demo Super Admin',
      generatedDate: '31 Oct 2026, 10:30 AM',
      format: 'PDF',
      status: 'Ready',
      requiredPermission: 'farmer.profile.view_all',
    },
    {
      id: 'REP-02',
      name: 'Monthly Sales Report',
      category: 'Orders & Sales',
      tabKey: 'Orders & Sales',
      generatedBy: 'Demo Super Admin',
      generatedDate: '30 Oct 2026, 04:15 PM',
      format: 'XLSX',
      status: 'Ready',
      requiredPermission: 'inventory.goods_receipt.record',
    },
    {
      id: 'REP-03',
      name: 'Inventory Stock Summary',
      category: 'Inventory',
      tabKey: 'Inventory',
      generatedBy: 'TOHFA Admin',
      generatedDate: '29 Oct 2026, 11:20 AM',
      format: 'PDF',
      status: 'Ready',
      requiredPermission: 'inventory.stock_ledger.view_own',
    },
    {
      id: 'REP-04',
      name: 'Audit Compliance Report',
      category: 'Audit',
      tabKey: 'Audit & Compliance',
      generatedBy: 'Demo Super Admin',
      generatedDate: '28 Oct 2026, 09:45 AM',
      format: 'PDF',
      status: 'Processing',
      requiredPermission: 'audit.view',
    },
    {
      id: 'REP-05',
      name: 'Farmer Payout Statement',
      category: 'Finance',
      tabKey: 'Finance',
      generatedBy: 'TOHFA Admin',
      generatedDate: '27 Oct 2026, 02:10 PM',
      format: 'XLSX',
      status: 'Ready',
      requiredPermission: 'payout.dues.view',
    },
    ...Array.from({ length: 13 }, (_, idx): ReportRecord => {
      const n = idx + 6;
      const cats = [
        { label: 'Produce', tab: 'Produce & Crops', perm: 'listing.queue.view_pending' },
        { label: 'Workforce', tab: 'Workforce', perm: 'wallet.cash_topup.process' },
        { label: 'Inventory', tab: 'Inventory', perm: 'inventory.stock_ledger.view_own' },
        { label: 'Orders & Sales', tab: 'Orders & Sales', perm: 'inventory.goods_receipt.record' },
        { label: 'Finance', tab: 'Finance', perm: 'payout.dues.view' },
      ];
      const pick = cats[idx % cats.length] ?? { label: 'Inventory', tab: 'Inventory', perm: 'inventory.stock_ledger.view_own' };
      return {
        id: `REP-${String(n).padStart(2, '0')}`,
        name: `${pick.label} Periodic Extract #${n}`,
        category: pick.label,
        tabKey: pick.tab,
        generatedBy: idx % 2 === 0 ? 'Demo Super Admin' : 'TOHFA Admin',
        generatedDate: `${Math.max(10, 26 - idx)} Oct 2026, 03:00 PM`,
        format: idx % 2 === 0 ? 'XLSX' : 'PDF',
        status: 'Ready',
        requiredPermission: pick.perm,
      };
    }),
  ]);

  readonly accessibleNotifications = computed(() => {
    this.rbac.activeRoles();
    return this.notifications().filter((n) => this.rbac.can(n.requiredPermission));
  });

  readonly visibleNotifTabs = computed(() => {
    this.rbac.activeRoles();
    return this.notifTabs.filter((tab) => this.canAccessNotifCategory(tab));
  });

  readonly visibleReportTabs = computed(() => {
    this.rbac.activeRoles();
    return this.reportTabs.filter((tab) => this.canAccessReportTab(tab));
  });

  readonly accessibleReports = computed(() => {
    this.rbac.activeRoles();
    return this.recentReports().filter((r) => this.rbac.can(r.requiredPermission));
  });

  // Computed Notifications Metrics & Filtering
  readonly unreadCount = computed(() => this.accessibleNotifications().filter((n) => !n.read).length);
  readonly highPriorityCount = computed(() => this.accessibleNotifications().filter((n) => n.priority === 'High').length);
  readonly todayNotifCount = computed(() => this.accessibleNotifications().filter((n) => n.dateBucket === 'Today').length);

  readonly filteredNotifications = computed(() => {
    const tab = this.notifTab();
    const q = this.notifSearch().trim().toLowerCase();
    const cat = this.notifCatFilter();
    const status = this.notifStatusFilter();
    const dateRange = this.notifDateFilter();

    return this.accessibleNotifications().filter((n) => {
      if (tab !== 'All' && n.category !== tab) return false;
      if (cat !== 'All' && n.category !== cat) return false;
      if (status === 'Unread' && n.read) return false;
      if (status === 'Read' && !n.read) return false;
      if (dateRange !== 'All' && n.dateBucket !== dateRange) return false;
      if (q && !`${n.title} ${n.description} ${n.category}`.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  readonly notifTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredNotifications().length / this.notifPageSize)));
  readonly notifPageNumbers = computed(() => Array.from({ length: this.notifTotalPages() }, (_, i) => i + 1));
  readonly pagedNotifications = computed(() => {
    const page = Math.min(this.notifPage(), this.notifTotalPages());
    const start = (page - 1) * this.notifPageSize;
    return this.filteredNotifications().slice(start, start + this.notifPageSize);
  });
  readonly notifRangeStart = computed(() =>
    this.filteredNotifications().length === 0 ? 0 : (Math.min(this.notifPage(), this.notifTotalPages()) - 1) * this.notifPageSize + 1
  );
  readonly notifRangeEnd = computed(() =>
    Math.min(Math.min(this.notifPage(), this.notifTotalPages()) * this.notifPageSize, this.filteredNotifications().length)
  );

  // Computed Reports Filtering
  readonly filteredReports = computed(() => {
    const tab = this.reportTab();
    const type = this.repTypeFilter();
    return this.accessibleReports().filter((r) => {
      if (tab !== 'Overview' && r.tabKey !== tab) return false;
      if (type !== 'All' && r.format !== type) return false;
      return true;
    });
  });

  readonly reportTotalPages = computed(() => Math.max(1, Math.ceil(this.filteredReports().length / this.reportPageSize)));
  readonly reportPageNumbers = computed(() => Array.from({ length: this.reportTotalPages() }, (_, i) => i + 1));
  readonly pagedReports = computed(() => {
    const page = Math.min(this.reportPage(), this.reportTotalPages());
    const start = (page - 1) * this.reportPageSize;
    return this.filteredReports().slice(start, start + this.reportPageSize);
  });
  readonly reportRangeStart = computed(() =>
    this.filteredReports().length === 0 ? 0 : (Math.min(this.reportPage(), this.reportTotalPages()) - 1) * this.reportPageSize + 1
  );
  readonly reportRangeEnd = computed(() =>
    Math.min(Math.min(this.reportPage(), this.reportTotalPages()) * this.reportPageSize, this.filteredReports().length)
  );

  readonly genStatusLabel = computed(() => {
    const pct = this.genPercent();
    if (pct < 25) return 'Current Step: Validating selected report parameters...';
    if (pct < 55) return 'Current Step: Fetching warehouse records...';
    if (pct < 90) return 'Current Step: Processing report data (32,480 records)...';
    return 'Current Step: Finalizing file for download...';
  });

  readonly filteredStockRows = computed(() => {
    const q = this.viewStockSearch().trim().toLowerCase();
    const st = this.viewStockStatusFilter();
    return this.inventoryStockRows.filter((row) => {
      if (st !== 'All' && row.status !== st) return false;
      if (q && !`${row.product} ${row.category} ${row.batchNo} ${row.warehouse}`.toLowerCase().includes(q)) return false;
      return true;
    });
  });

  readonly stockTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.filteredStockRows().length / this.viewStockPageSize()))
  );
  readonly stockPageNumbers = computed(() => Array.from({ length: this.stockTotalPages() }, (_, i) => i + 1));
  readonly pagedStockRows = computed(() => {
    const page = Math.min(this.viewStockPage(), this.stockTotalPages());
    const size = this.viewStockPageSize();
    const start = (page - 1) * size;
    return this.filteredStockRows().slice(start, start + size);
  });
  readonly stockRangeStart = computed(() =>
    this.filteredStockRows().length === 0 ? 0 : (Math.min(this.viewStockPage(), this.stockTotalPages()) - 1) * this.viewStockPageSize() + 1
  );
  readonly stockRangeEnd = computed(() =>
    Math.min(Math.min(this.viewStockPage(), this.stockTotalPages()) * this.viewStockPageSize(), this.filteredStockRows().length)
  );

  ngOnInit(): void {
    this.querySub = this.route.queryParams.subscribe((params) => {
      const view = params['view'] as NrView | undefined;
      if (view === 'export_report') {
        if (!this.canExportReports()) {
          this.exportFullReviewMode.set(false);
          this.currentView.set(this.canViewReports() ? 'reports' : 'notifications');
          this.showToast('You do not have permission to export reports.');
        } else {
          this.exportFullReviewMode.set(params['step'] === 'review');
          this.currentView.set('export_report');
        }
      } else if (view === 'reports' || view === 'view_report') {
        if (!this.canViewReports()) {
          this.currentView.set('notifications');
          this.showToast('You do not have permission to view reports.');
        } else {
          this.exportFullReviewMode.set(false);
          if (view === 'view_report') {
            const reportName = typeof params['report'] === 'string' && params['report'].trim() ? params['report'].trim() : '';
            if (reportName) this.viewReportTitle.set(reportName);
            const tabParam = params['tab'];
            if (tabParam === 'data' || tabParam === 'charts' || tabParam === 'details') {
              this.viewReportTab.set(tabParam);
            }
          }
          this.currentView.set(view);
        }
      } else {
        this.exportFullReviewMode.set(false);
        this.currentView.set('notifications');
      }
      this.openMenuId.set(null);
    });
  }

  canAccessNotifCategory(cat: string): boolean {
    switch (cat) {
      case 'All':
        return true;
      case 'Orders':
      case 'Receiving':
        return this.rbac.can('inventory.goods_receipt.record');
      case 'Inventory':
        return this.rbac.can('inventory.stock_ledger.view_own');
      case 'Finance':
        return (
          this.rbac.can('payout.dues.view') ||
          this.rbac.can('payout.view') ||
          this.rbac.can('wallet.cash_topup.process')
        );
      case 'Returns':
        return this.rbac.can('rma.request.process');
      case 'Audit':
        return this.rbac.can('audit.view');
      case 'System':
        return this.rbac.can('notification.own.view');
      default:
        return true;
    }
  }

  canAccessReportTab(tab: string): boolean {
    switch (tab) {
      case 'Overview':
        return this.rbac.can('report.export.file');
      case 'Farmers':
        return this.rbac.can('farmer.profile.view_all');
      case 'Produce & Crops':
        return this.rbac.can('listing.queue.view_pending');
      case 'Orders & Sales':
        return this.rbac.can('inventory.goods_receipt.record');
      case 'Inventory':
        return this.rbac.can('inventory.stock_ledger.view_own');
      case 'Finance':
        return this.rbac.can('payout.dues.view') || this.rbac.can('finance.pnl.view');
      case 'Audit & Compliance':
        return this.rbac.can('audit.view');
      case 'Workforce':
        return this.rbac.can('wallet.cash_topup.process');
      default:
        return true;
    }
  }

  canOpenNotifTarget(item: NotificationItem): boolean {
    return this.rbac.can(item.requiredPermission);
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
    if (this.genTimer) {
      clearInterval(this.genTimer);
    }
  }

  navigateTo(view: NrView, extras?: Record<string, string>): void {
    this.openMenuId.set(null);
    if (view === 'notifications') {
      void this.router.navigate(['/reports']);
    } else if (view === 'view_report') {
      void this.router.navigate(['/reports'], {
        queryParams: {
          view: 'view_report',
          report: this.viewReportTitle(),
          tab: this.viewReportTab(),
          ...(extras ?? {}),
        },
      });
    } else {
      void this.router.navigate(['/reports'], {
        queryParams: { view, ...(extras ?? {}) },
      });
    }
  }

  openExportStep5Review(): void {
    this.exportFullReviewMode.set(true);
    this.navigateTo('export_report', { step: 'review' });
  }

  backToExportBuilder(): void {
    this.exportFullReviewMode.set(false);
    this.navigateTo('export_report');
  }

  switchViewReportTab(tab: 'data' | 'charts' | 'details'): void {
    this.viewReportTab.set(tab);
    this.navigateTo('view_report', { tab });
  }

  toggleMenu(id: string): void {
    this.openMenuId.set(this.openMenuId() === id ? null : id);
  }

  notifIcon(cat: NotifCategory): string {
    switch (cat) {
      case 'Orders':
        return 'shopping_cart';
      case 'Inventory':
        return 'inventory_2';
      case 'Receiving':
        return 'local_shipping';
      case 'Finance':
        return 'payments';
      case 'Returns':
        return 'assignment_return';
      case 'Audit':
        return 'verified_user';
      default:
        return 'settings';
    }
  }

  reportCatIcon(cat: string): string {
    if (cat.includes('Farmer')) return 'diversity_3';
    if (cat.includes('Order')) return 'shopping_cart';
    if (cat.includes('Inventory')) return 'inventory_2';
    if (cat.includes('Audit')) return 'verified_user';
    if (cat.includes('Finance')) return 'account_balance_wallet';
    return 'bar_chart';
  }

  markAllRead(): void {
    if (!this.canMarkRead()) {
      this.showToast('You do not have permission to mark notifications as read.');
      return;
    }
    this.notifications.update((list) => list.map((n) => ({ ...n, read: true })));
    this.showToast('All notifications marked as read.');
  }

  toggleNotifRead(id: string): void {
    if (!this.canMarkRead()) return;
    this.openMenuId.set(null);
    this.notifications.update((list) => list.map((n) => (n.id === id ? { ...n, read: !n.read } : n)));
  }

  navigateToModuleForNotif(item: NotificationItem): void {
    this.openMenuId.set(null);
    if (!item.read && this.canMarkRead()) {
      this.notifications.update((list) => list.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    }
    if (!this.canOpenNotifTarget(item)) {
      this.showToast('Your current role does not have access to this module.');
      return;
    }
    if (item.routePath === '/reports' && item.queryParams) {
      void this.router.navigate([item.routePath], { queryParams: item.queryParams });
    } else {
      void this.router.navigate([item.routePath]);
    }
  }

  openFullNotifSettings(): void {
    this.notifSettingsOpen.set(false);
    void this.router.navigate(['/settings'], { queryParams: { section: 'notifications' } });
  }

  resetNotifFilters(): void {
    this.notifTab.set('All');
    this.notifSearch.set('');
    this.notifCatFilter.set('All');
    this.notifStatusFilter.set('All');
    this.notifDateFilter.set('All');
    this.notifPage.set(1);
  }

  resetReportFilters(): void {
    this.reportTab.set('Overview');
    this.repDateRange = 'Oct 1 - Oct 31, 2026';
    this.repZoneFilter = 'All';
    this.repWarehouseFilter = 'All';
    this.repTypeFilter.set('All');
    this.reportPage.set(1);
  }

  saveNotifSettings(): void {
    if (!this.canManageNotifPrefs()) {
      this.notifSettingsOpen.set(false);
      return;
    }
    this.notifSettingsOpen.set(false);
    this.showToast('Notification preferences saved.');
  }

  openExportWizard(): void {
    if (!this.canExportReports()) {
      this.showToast('Your current role has read-only access and cannot export reports.');
      return;
    }
    this.exportFullReviewMode.set(false);
    this.navigateTo('export_report');
  }

  openExportWithReport(reportName: string): void {
    this.openMenuId.set(null);
    if (!this.canExportReports()) {
      this.showToast('Your current role has read-only access and cannot re-export reports.');
      return;
    }
    this.selectedExportReport.set(reportName);
    this.exportFullReviewMode.set(false);
    this.navigateTo('export_report');
  }

  selectExportPeriod(preset: string): void {
    this.exportPeriodPreset.set(preset);
    if (preset === 'Today') {
      this.exportFromDate = '25 Sep 2026';
      this.exportToDate = '25 Sep 2026';
    } else if (preset === 'This Week') {
      this.exportFromDate = '19 Sep 2026';
      this.exportToDate = '25 Sep 2026';
    } else if (preset === 'This Month') {
      this.exportFromDate = '01 Sep 2026';
      this.exportToDate = '25 Sep 2026';
    }
  }

  selectedExportDescription(): string {
    return (
      this.exportReportCatalog.find((r) => r.name === this.selectedExportReport())?.desc ??
      'Comprehensive operational extract across warehouses.'
    );
  }

  formatExtensionLabel(): string {
    const fmt = this.exportFormat();
    if (fmt === 'Excel') return 'Excel (.xlsx)';
    if (fmt === 'CSV') return 'CSV (.csv)';
    return 'PDF (.pdf)';
  }

  resetExportBuilder(): void {
    this.selectedExportReport.set('Inventory Report');
    this.exportWarehouse.set('Coonoor Warehouse');
    this.exportFromDate = '01 Sep 2026';
    this.exportToDate = '25 Sep 2026';
    this.exportPeriodPreset.set('This Month');
    this.exportFormat.set('Excel');
    this.exportChannel.set('All');
    this.exportStatusFilter.set('All');
    this.exportCategory.set('All Categories');
  }

  startExportGeneration(): void {
    if (!this.canExportReports()) {
      this.showToast('You do not have permission to generate or export reports.');
      return;
    }
    if (this.exportDeliveryMode() === 'schedule' && this.exportFullReviewMode()) {
      if (!this.canScheduleExport()) {
        this.showToast('Your current role cannot schedule automated exports.');
        return;
      }
      this.showToast(
        `Scheduled ${this.selectedExportReport()} (${this.scheduleFrequency} on ${this.scheduleDay} at ${this.scheduleTime}).`
      );
      this.exportFullReviewMode.set(false);
      this.navigateTo('reports');
      return;
    }

    this.genPercent.set(20);
    this.generatingModalOpen.set(true);

    if (this.genTimer) clearInterval(this.genTimer);
    this.genTimer = setInterval(() => {
      const next = this.genPercent() + 26;
      if (next >= 100) {
        this.genPercent.set(100);
        if (this.genTimer) clearInterval(this.genTimer);
        setTimeout(() => {
          this.finishExportGeneration();
        }, 350);
      } else {
        this.genPercent.set(next);
      }
    }, 450);
  }

  cancelGeneration(): void {
    if (this.genTimer) clearInterval(this.genTimer);
    this.generatingModalOpen.set(false);
  }

  private finishExportGeneration(): void {
    this.generatingModalOpen.set(false);
    const fmt = this.exportFormat();
    const extFormat: 'PDF' | 'XLSX' | 'CSV' = fmt === 'PDF' ? 'PDF' : fmt === 'CSV' ? 'CSV' : 'XLSX';
    const repName = this.selectedExportReport();

    const newRep: ReportRecord = {
      id: `REP-${String(this.recentReports().length + 1).padStart(2, '0')}`,
      name: repName,
      category: 'Inventory',
      tabKey: 'Inventory',
      generatedBy: 'Demo Super Admin',
      generatedDate: 'Just now',
      format: extFormat,
      status: 'Ready',
      requiredPermission: 'inventory.stock_ledger.view_own',
    };

    this.recentReports.update((list) => [newRep, ...list]);
    this.triggerFileDownload(repName, extFormat);
    this.viewReportTitle.set(repName);
    this.viewReportTab.set('data');
    this.showToast(`${repName} generated (${extFormat}).`);
    this.navigateTo('view_report');
  }

  openViewReport(name: string, tab: 'data' | 'charts' | 'details' = 'data'): void {
    this.openMenuId.set(null);
    if (!this.canViewReports()) {
      this.showToast('You do not have permission to view reports.');
      return;
    }
    this.viewReportTitle.set(name);
    this.viewReportTab.set(tab);
    this.viewStockPage.set(1);
    this.navigateTo('view_report', { report: name, tab });
  }

  shareCurrentReport(): void {
    if (!this.canViewReports()) return;
    this.showToast(`Shareable link for "${this.viewReportTitle()}" copied.`);
  }

  downloadViewReportFormat(fmt: 'PDF' | 'XLSX'): void {
    if (!this.canViewReports()) {
      this.showToast('You do not have permission to download reports.');
      return;
    }
    this.triggerFileDownload(this.viewReportTitle(), fmt);
    this.showToast(`Downloading ${this.viewReportTitle()} (${fmt})...`);
  }

  downloadReport(rep: ReportRecord): void {
    this.openMenuId.set(null);
    if (!this.canViewReports()) {
      this.showToast('You do not have permission to download reports.');
      return;
    }
    this.triggerFileDownload(rep.name, rep.format);
    this.showToast(`Downloading ${rep.name} (${rep.format})...`);
  }

  private triggerFileDownload(name: string, format: 'PDF' | 'XLSX' | 'CSV'): void {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const ext = format === 'PDF' ? 'txt' : 'csv';
    const content = [
      `TOHFA Report Export,${name}`,
      `Warehouse,${this.exportWarehouse()}`,
      `Period,${this.exportFromDate} - ${this.exportToDate}`,
      `Channel,${this.exportChannel()}`,
      `Status,${this.exportStatusFilter()}`,
      `Format,${format}`,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private showToast(msg: string): void {
    this.toastMessage.set(msg);
    setTimeout(() => {
      if (this.toastMessage() === msg) {
        this.toastMessage.set(null);
      }
    }, 3200);
  }
}
