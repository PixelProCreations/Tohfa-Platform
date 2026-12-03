import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, type OnDestroy, type OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import type { Subscription } from 'rxjs';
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
  private querySub?: Subscription | undefined;
  private genTimer?: ReturnType<typeof setInterval> | undefined;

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

  // Seeded Notifications (24 total, 6 unread, 2 high priority, 8 today)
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
      routePath: '/inventory',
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
      routePath: '/inventory',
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
      routePath: '/finance',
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
      routePath: '/purchases',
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
      routePath: '/finance',
    },
    ...Array.from({ length: 16 }, (_, idx): NotificationItem => {
      const n = idx + 9;
      const cats: NotifCategory[] = ['Receiving', 'Orders', 'Inventory', 'Finance', 'Returns', 'System'];
      const cat = cats[idx % cats.length] ?? 'System';
      return {
        id: `N-${String(n).padStart(2, '0')}`,
        title: `${cat} Activity #${100 + n}`,
        description: `Operational update logged at Nilgiris hub for ${cat.toLowerCase()} queue.`,
        category: cat,
        timeLabel: idx < 3 ? 'Today · 08:15 AM' : idx < 8 ? 'Yesterday · 5:10 PM' : '3 days ago',
        dateBucket: idx < 3 ? 'Today' : idx < 8 ? 'Yesterday' : 'Older',
        read: n > 10,
        priority: 'Normal',
        routePath: cat === 'Finance' ? '/finance' : cat === 'Orders' ? '/purchases' : '/inventory',
      };
    }),
  ]);

  // Seeded Recent Reports (18 total)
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
    },
    ...Array.from({ length: 13 }, (_, idx): ReportRecord => {
      const n = idx + 6;
      const cats = [
        { label: 'Produce', tab: 'Produce & Crops' },
        { label: 'Workforce', tab: 'Workforce' },
        { label: 'Inventory', tab: 'Inventory' },
        { label: 'Orders & Sales', tab: 'Orders & Sales' },
        { label: 'Finance', tab: 'Finance' },
      ];
      const pick = cats[idx % cats.length] ?? { label: 'Inventory', tab: 'Inventory' };
      return {
        id: `REP-${String(n).padStart(2, '0')}`,
        name: `${pick.label} Periodic Extract #${n}`,
        category: pick.label,
        tabKey: pick.tab,
        generatedBy: idx % 2 === 0 ? 'Demo Super Admin' : 'TOHFA Admin',
        generatedDate: `${Math.max(10, 26 - idx)} Oct 2026, 03:00 PM`,
        format: idx % 2 === 0 ? 'XLSX' : 'PDF',
        status: 'Ready',
      };
    }),
  ]);

  // Computed Notifications Metrics & Filtering
  readonly unreadCount = computed(() => this.notifications().filter((n) => !n.read).length);
  readonly highPriorityCount = computed(() => this.notifications().filter((n) => n.priority === 'High').length);
  readonly todayNotifCount = computed(() => this.notifications().filter((n) => n.dateBucket === 'Today').length);

  readonly filteredNotifications = computed(() => {
    const tab = this.notifTab();
    const q = this.notifSearch().trim().toLowerCase();
    const cat = this.notifCatFilter();
    const status = this.notifStatusFilter();
    const dateRange = this.notifDateFilter();

    return this.notifications().filter((n) => {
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
    return this.recentReports().filter((r) => {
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
      if (view === 'reports' || view === 'export_report' || view === 'notifications' || view === 'view_report') {
        this.currentView.set(view);
      } else {
        this.currentView.set('notifications');
      }
      this.openMenuId.set(null);
    });
  }

  ngOnDestroy(): void {
    this.querySub?.unsubscribe();
    if (this.genTimer) {
      clearInterval(this.genTimer);
    }
  }

  navigateTo(view: NrView): void {
    this.openMenuId.set(null);
    if (view === 'notifications') {
      void this.router.navigate(['/reports']);
    } else {
      void this.router.navigate(['/reports'], { queryParams: { view } });
    }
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
    this.notifications.update((list) => list.map((n) => ({ ...n, read: true })));
    this.showToast('All notifications marked as read.');
  }

  toggleNotifRead(id: string): void {
    this.openMenuId.set(null);
    this.notifications.update((list) => list.map((n) => (n.id === id ? { ...n, read: !n.read } : n)));
  }

  navigateToModuleForNotif(item: NotificationItem): void {
    this.openMenuId.set(null);
    void this.router.navigate([item.routePath]);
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
    this.notifSettingsOpen.set(false);
    this.showToast('Notification preferences saved.');
  }

  openExportWizard(): void {
    this.exportFullReviewMode.set(false);
    this.navigateTo('export_report');
  }

  openExportWithReport(reportName: string): void {
    this.openMenuId.set(null);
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
    if (this.exportDeliveryMode() === 'schedule' && this.exportFullReviewMode()) {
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
    this.viewReportTitle.set(name);
    this.viewReportTab.set(tab);
    this.viewStockPage.set(1);
    this.navigateTo('view_report');
  }

  shareCurrentReport(): void {
    this.showToast(`Shareable link for "${this.viewReportTitle()}" copied.`);
  }

  downloadViewReportFormat(fmt: 'PDF' | 'XLSX'): void {
    this.triggerFileDownload(this.viewReportTitle(), fmt);
    this.showToast(`Downloading ${this.viewReportTitle()} (${fmt})...`);
  }

  downloadReport(rep: ReportRecord): void {
    this.openMenuId.set(null);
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
