import React, { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { fetchMe, type UserMe } from '../../../farmer/api/auth';
import { useAdminMe } from '../../permissions/useAdminMe';
import { AdminSessionErrorBanner } from './AdminSessionErrorBanner';
import { makeCan, type Can } from '../../permissions/can';
import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  OverviewCardsGrid,
  OverviewDashboardCard,
  OverviewSectionHeader,
} from '../../components/OverviewDashboardCard';
import { OverviewActionCard, OverviewApprovalCard, OverviewQueueCard } from '../../components/OverviewSuperAdminCards';
import { AdminHomeBanner, type AdminHeaderSearchResult } from '../../components/AdminHomeBanner';
import { AdminHomeHeroCard } from '../../components/AdminHomeHeroCard';
import { useAdminWeather } from '../../api/weather';
import {
  BellIcon,
  CashBillIcon,
  ChevronRightIcon,
  FairPriceIcon,
  FilterSlidersIcon,
  InboxTrayIcon,
  NavFarmersIcon,
  NavFinanceIcon,
  NavHomeIcon,
  NavMenuIcon,
  NavWarehouseIcon,
  PieChartIcon,
  ShieldIcon,
  StoreIcon,
  SwitchArrowsIcon,
  TrashIcon,
  UserAvatarIcon,
  UserPlusIcon,
  ClipboardListIcon,
} from '../../components/AdminIcons';
import { t } from '../../i18n';
import { useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { getFarmerSummary } from '../../api/farmers';
import { listCustomers } from '../../api/customers';
import { listAdminAccounts } from '../../api/adminAccounts';
import { countActiveStaff } from '../../api/staff';
import { listNotifications } from '../../api/notifications';
import { useListingQueue } from '../../api/listingsHooks';
import { listApprovals } from '../../api/approvals';
import { listAuditLog, type AuditLogEntryDto } from '../../api/auditLog';
import { SystemSettingsFlow } from './SystemSettingsFlow';
import { DashboardSwitcherScreen } from './dashboard-switch/DashboardSwitcherScreen';
import { DashboardViewAsHost } from './dashboard-switch/DashboardViewAsHost';
import type { ViewAsTarget } from './dashboard-switch/dashboardSwitchModel';
import { listTasks } from '../../api/tasks';
import { exactCount } from './audit-schedule/scheduleFormat';
import { tohfaDateStamp } from '../tohfa-home/tohfaHomeLogic';
import {
  SA_HOME_PREVIEW_LIMIT,
  adminDayPhase,
  adminGreetingKey,
  adminPhaseBadge,
  adminPhaseSubtitle,
  adminWeatherDisplay,
  greetingNameText,
  lastUpdatedText,
  saHomeActivityItems,
  saHomeApprovalItems,
  saHomeKpiValues,
  saHomeWorkItems,
  unreadBadgeText,
  type AdminWeatherDisplay,
  type SaHomeActivityItem,
  type SaHomeApprovalItem,
  type SaHomeKpiValues,
  type SaHomeWorkItem,
} from './superAdminHomeFigures';
import type { WarehouseScope } from '../warehouse';
import { SuperAdminMoreScreen } from './SuperAdminMoreScreen';
import { canOpenFarmers } from '../farmers/flow/farmersFlowNav';
import { FarmerManagementFlow, type FarmerManagementSubView } from '../farmers/FarmerManagementFlow';
import { InventoryFlow } from '../warehouse/inventory/InventoryFlow';
import {
  FinanceManagementFlow,
  PLStatementScreen,
  PayoutProcessingScreen,
  ProfitLossScreen,
  PaymentMethodsScreen,
} from '../finance';
import { FinanceBusinessOverviewScreen } from './FinanceBusinessOverviewScreen';
import { NotificationsFlow } from '../warehouse/notifications/NotificationsFlow';
import { PricingFlow } from '../pricing/PricingFlow';
import { ListingsFlow } from '../listings/ListingsFlow';
import { ProduceControlFlow } from '../produce';
import { PurchaseSalesOrdersScreen } from '../sales/PurchaseSalesOrdersScreen';
import { CustomersManagementFlow } from '../customers-management';
import { OrdersFlow } from '../warehouse/orders/OrdersFlow';
import { StaffFlow } from '../warehouse/staff-attendance/StaffFlow';
import { AuditManagementFlow } from '../audits/AuditManagementFlow';
import { InputsPestManagementFlow } from '../inputs';
import { CommunityKnowledgeFlow } from '../community';
import { AdminZoneManagementScreen } from '../zones';
import { AdminAccountsFlow } from './admin-accounts/AdminAccountsFlow';
import { ApprovalsFlow } from './ApprovalsFlow';
import { ApprovalDetailPayoutScreen } from './ApprovalDetailPayoutScreen';
import { WorkQueueScreen } from '../work-queue/WorkQueueScreen';
import { AlertThresholdsScreen } from './AlertThresholdsScreen';
import { ComplianceTierThresholdsScreen, type AlertThresholdData } from './ComplianceTierThresholdsScreen';
import { BulkPriceUpdateScreen } from './BulkPriceUpdateScreen';
import { FairPriceCeilingScreen } from './FairPriceCeilingScreen';
import { RetailPricingScreen } from './RetailPricingScreen';
import { ScheduleMarketOpenCloseScreen } from './ScheduleMarketOpenCloseScreen';
import { MarketControlCard } from './MarketControlCard';
import type { UpcomingScheduleGroup } from '../../api/marketControlModel';
import { UpdateFairPriceScreen, type FairPriceSelection } from './UpdateFairPriceScreen';
import { EditRetailPriceScreen } from '../pricing/overview/EditRetailPriceScreen';
import type { RetailPriceRowView } from '../../api/pricingTypes';
import { TransfersFlow } from '../warehouse/transfers/TransfersFlow';
import {
  AdminReportsMainScreen,
  AnalyticsDashboardScreen,
  FarmerPerformanceReportScreen,
  WarehouseOpsReportScreen,
  ReportBuilderScreen,
  SystemAlertsScreen,
  AnnouncementsScreen,
  AllRecentReportsScreen,
} from '../reports';
import { ReportsScreen } from '../warehouse/reports/ReportsScreen';
import { ProfileFlow } from '../warehouse/profile-settings/ProfileFlow';
import type { ProfileRoute } from '../warehouse/profile-settings/types';
import { AdminOperationsOverviewScreen } from './AdminOperationsOverviewScreen';
import { BackPage } from '../warehouse/BackPage';

const WEATHER_HUB_COORDS = [
  { id: 'WH-MAIN', label: 'Ooty Hub', latitude: 11.4102, longitude: 76.695 },
  { id: 'WH-COON', label: 'Coonoor Hub', latitude: 11.353, longitude: 76.7959 },
  { id: 'WH-KOT', label: 'Kotagiri Hub', latitude: 11.4218, longitude: 76.8617 },
  { id: 'WH-GUD', label: 'Gudalur Hub', latitude: 11.503, longitude: 76.4917 },
] as const;

export type SuperAdminTab = 'Overview' | 'Farmers' | 'Warehouse' | 'Finance' | 'Menu';

export interface SuperAdminDashboardScreenProps {
  can?: Can | undefined;
  scope?: WarehouseScope | undefined;
  role?: string | undefined;
  onSignOut: () => void;
  onSwitchRole?: (() => void) | undefined;
  onNavigate?: ((screen: string, params?: Record<string, unknown>) => void) | undefined;
  initialTab?: SuperAdminTab | undefined;
}

export function SuperAdminDashboardScreen({
  can: propsCan,
  scope: _propsScope,
  onSignOut,
  onSwitchRole,
  onNavigate,
  initialTab = 'Overview',
}: SuperAdminDashboardScreenProps) {
  const [activeTab, setActiveTab] = useState<SuperAdminTab>(initialTab);
  const [profileInitialScreen, setProfileInitialScreen] = useState<ProfileRoute>('Settings');
  // /auth/me is retried and, if it still fails, said out loud with a Retry (never a silent deny-all).
  const { user, status: meStatus, retry: retryMe } = useAdminMe<UserMe>(fetchMe);
  const [selectedPayoutId, setSelectedPayoutId] = useState<string | undefined>(undefined);
  // Set when the Market Control card opens the schedule screen to edit a grouped row.
  const [scheduleEdit, setScheduleEdit] = useState<UpcomingScheduleGroup | undefined>(undefined);

  // Sub-screen navigation states
  const [activeSubScreen, setActiveSubScreen] = useState<
    | 'allocation'
    | 'fair_price_ceiling'
    | 'retail_pricing'
    | 'approval_inbox'
    | 'approval_payout_detail'
    | 'transfers_flow'
    | 'work_queue'
    | 'orders'
    | 'customers'
    | 'staff'
    | 'manage_admins'
    | 'create_admin'
    | 'admin_activity'
    | 'audit_log'
    | 'switch_dashboard'
    | 'alert_thresholds'
    | 'schedule_market'
    | 'audit_management'
    | 'produce_control'
    | 'inputs_pest'
    | 'purchase_orders'
    | 'pricing_flow'
    | 'listings'
    | 'community'
    | 'zone_management'
    | 'reports'
    | 'reports_main'
    | 'notifications'
    | 'settings'
    | 'config_main'
    | 'config_channel'
    | 'config_integration'
    | 'config_company'
    | 'config_audit_logs'
    | 'payout_processing'
    | 'finance_flow'
    | 'profit_loss'
    | 'payment_methods'
    | 'finance_business_overview'
    | 'bulk_price_update'
    | 'update_fair_price'
    | 'edit_retail_price'
    | 'compliance_tier_thresholds'
    | null
  >(null);

  const [selectedFairPrice, setSelectedFairPrice] = useState<FairPriceSelection | undefined>(undefined);
  const [selectedRetailRow, setSelectedRetailRow] = useState<RetailPriceRowView | undefined>(undefined);

  const [selectedThresholdData, setSelectedThresholdData] = useState<AlertThresholdData | undefined>(undefined);
  const [activeReportsSub, setActiveReportsSub] = useState<
    | 'analytics'
    | 'pl'
    | 'farmerPerformance'
    | 'warehouseOps'
    | 'builder'
    | 'alerts'
    | 'announcements'
    | 'allRecent'
    | 'operational'
    | null
  >(null);
  const [_selectedIntegrationId, _setSelectedIntegrationId] = useState<string>('razorpay');
  const [farmerInitialTab, setFarmerInitialTab] = useState<'farmers' | 'applications'>('farmers');
  // Home's Recent Activity: the system Audit Log (GET /admin/audit-log), at one entry when a row was tapped.
  const [auditEntry, setAuditEntry] = useState<AuditLogEntryDto | null>(null);
  // "Switch dashboard" (More): another admin dashboard in view-as mode, under a banner leading back here.
  const [viewAs, setViewAs] = useState<ViewAsTarget | null>(null);
  const openAuditLog = (entry: AuditLogEntryDto | null = null) => {
    setAuditEntry(entry);
    setActiveSubScreen('audit_log');
  };
  const [farmerSubView, setFarmerSubView] = useState<FarmerManagementSubView>('overview');
  const farmerUserScope = useMemo(
    () => ({ warehouseId: undefined }),
    [],
  );

  const [warehouseModule, setWarehouseModule] = useState<
    'admin' | 'transfers' | 'inventory' | 'staff'
  >('admin');
  const [inventoryInitialScreen, setInventoryInitialScreen] = useState<string>('M3S01');
  const [inventoryScope, setInventoryScope] = useState<WarehouseScope>({
    warehouseId: undefined,
    warehouseName: 'All Warehouses',
  });
  const [financeSubScreen, setFinanceSubScreen] = useState<string>('overview');

  const handleSelectTab = (tab: SuperAdminTab) => {
    if (tab === 'Farmers') {
      setFarmerInitialTab('farmers');
      setFarmerSubView('overview');
    }
    if (tab === 'Warehouse') {
      setWarehouseModule('admin');
    }
    setActiveTab(tab);
  };


  const adminCan = useMemo(() => makeCan(user?.permissions), [user]);
  const activeCan = propsCan ?? adminCan;
  // Home figures: gated on the same `can` the rest of the shell uses, so a
  // code the admin lacks never fires a request the server would refuse.
  const home = useSuperAdminHomeData(activeCan);

  const allWarehouses = useMemo<WarehouseScope>(
    () => ({ warehouseId: undefined, warehouseName: t('profile.scope.allWarehouses') }),
    [],
  );
  const [headerSearchQuery, setHeaderSearchQuery] = useState('');

  const saSearchResults = useMemo<AdminHeaderSearchResult[]>(() => {
    const q = headerSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: AdminHeaderSearchResult[] = [];
    const shortcuts: Array<{ id: string; title: string; open: () => void }> = [
      { id: 'pricing-flow', title: 'Market & Pricing', open: () => setActiveSubScreen('pricing_flow') },
      { id: 'fair-prices', title: 'Fair Prices', open: () => setActiveSubScreen('fair_price_ceiling') },
      { id: 'retail-prices', title: 'Manage Retail Prices', open: () => setActiveSubScreen('retail_pricing') },
      { id: 'approval-inbox', title: 'Approval Inbox', open: () => setActiveSubScreen('approval_inbox') },
      { id: 'work-queue', title: 'Work Queue', open: () => setActiveSubScreen('work_queue') },
      { id: 'transfers', title: 'Manage Transfers', open: () => setActiveSubScreen('transfers_flow') },
      { id: 'allocation', title: 'Configure Allocation', open: () => setActiveSubScreen('allocation') },
      { id: 'create-admin', title: 'Create Admin', open: () => setActiveSubScreen('create_admin') },
      { id: 'manage-admins', title: 'Manage Admins', open: () => setActiveSubScreen('manage_admins') },
      { id: 'alert-thresholds', title: 'Alert Thresholds', open: () => setActiveSubScreen('alert_thresholds') },
      { id: 'audits', title: 'Audit Management', open: () => setActiveSubScreen('audit_management') },
      { id: 'produce', title: 'Produce & Farm Data', open: () => setActiveSubScreen('produce_control') },
      { id: 'customers', title: 'Customers', open: () => setActiveSubScreen('customers') },
      { id: 'payouts', title: 'Payouts', open: () => setActiveSubScreen('payout_processing') },
      { id: 'reports', title: 'Reports & Analytics', open: () => setActiveSubScreen('reports_main') },
      { id: 'recent-activity', title: 'Recent Activity', open: () => openAuditLog() },
      {
        id: 'farmers-tab',
        title: 'Farmers',
        open: () => {
          setFarmerInitialTab('farmers');
          setFarmerSubView('overview');
          setActiveTab('Farmers');
        },
      },
      {
        id: 'warehouse-tab',
        title: 'Warehouse',
        open: () => {
          setWarehouseModule('admin');
          setActiveTab('Warehouse');
        },
      },
    ];
    for (const s of shortcuts) {
      if (s.title.toLowerCase().includes(q)) {
        results.push({
          id: s.id,
          title: s.title,
          subtitle: t('homeDashboards.sa.search.section'),
          onPress: () => {
            setHeaderSearchQuery('');
            s.open();
          },
        });
      }
    }
    for (const wq of home.workQueue) {
      if (wq.title.toLowerCase().includes(q) || wq.meta.toLowerCase().includes(q)) {
        results.push({
          id: `wq-${wq.itemKey}`,
          title: wq.title,
          subtitle: `${t('homeDashboards.sa.search.workQueue')} · ${wq.meta}`,
          onPress: () => {
            setHeaderSearchQuery('');
            setActiveSubScreen('work_queue');
          },
        });
      }
    }
    for (const ap of home.approvals) {
      if (ap.title.toLowerCase().includes(q) || ap.category.toLowerCase().includes(q) || ap.meta.toLowerCase().includes(q)) {
        results.push({
          id: `ap-${ap.type}-${ap.id}`,
          title: ap.title,
          subtitle: `${t('homeDashboards.sa.search.approval')} · ${ap.category}`,
          onPress: () => {
            setHeaderSearchQuery('');
            setActiveSubScreen('approval_inbox');
          },
        });
      }
    }
    for (const actItem of home.recentActivity) {
      if (actItem.title.toLowerCase().includes(q) || actItem.meta.toLowerCase().includes(q)) {
        results.push({
          id: `act-${actItem.id}`,
          title: actItem.title,
          subtitle: `${t('homeDashboards.sa.search.activity')} · ${actItem.meta}`,
          onPress: () => {
            setHeaderSearchQuery('');
            openAuditLog(actItem.entry);
          },
        });
      }
    }
    return results;
  }, [headerSearchQuery, home.workQueue, home.approvals, home.recentActivity]);

  // ─── Active Sub-Screens Rendering ───────────────────────────────────────────

  if (viewAs !== null) {
    return (
      <DashboardViewAsHost
        target={viewAs}
        can={activeCan}
        onSignOut={onSignOut}
        onExit={() => {
          setViewAs(null);
          setActiveSubScreen(null);
          setActiveTab('Menu');
        }}
      />
    );
  }

  if (activeSubScreen === 'switch_dashboard') {
    return (
      <BackPage>
        <DashboardSwitcherScreen
          can={activeCan}
          onBack={() => setActiveSubScreen(null)}
          onSelect={(target) => {
            setActiveSubScreen(null);
            setViewAs(target);
          }}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'notifications') {
    return (
      <BackPage>
        <NotificationsFlow
          scope={{}}
          can={activeCan}
          onBack={() => setActiveSubScreen(null)}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'pricing_flow') {
    return (
      <BackPage>
        <PricingFlow
          can={activeCan}
          onBack={() => setActiveSubScreen(null)}
          onNavigateToListingApproval={() => setActiveSubScreen('listings')}
          onOpenNotifications={() => setActiveSubScreen('notifications')}
        />
      </BackPage>
    );
  }

  // "Listings Queue" on the Market & Pricing home opens the listing approval
  // queue its label names (it used to open the Work Queue task list). No
  // warehouseId: Super Admin sees every warehouse, as on the Tohfa host.
  if (activeSubScreen === 'listings') {
    return (
      <BackPage>
        <ListingsFlow can={activeCan} onBack={() => setActiveSubScreen('pricing_flow')} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'community') {
    return (
      <BackPage>
        <CommunityKnowledgeFlow can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'zone_management') {
    return (
      <BackPage>
        <AdminZoneManagementScreen can={adminCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'produce_control') {
    return (
      <BackPage>
        <ProduceControlFlow can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'inputs_pest') {
    return (
      <BackPage>
        <InputsPestManagementFlow can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'purchase_orders') {
    return (
      <BackPage>
        <PurchaseSalesOrdersScreen can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'audit_management') {
    return (
      <BackPage>
        <AuditManagementFlow can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'customers') {
    return (
      <BackPage>
        <CustomersManagementFlow can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'orders') {
    return (
      <BackPage>
        <OrdersFlow scope={allWarehouses} can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'allocation') {
    return (
      <BackPage>
        <InventoryFlow scope={allWarehouses} can={activeCan} initialScreen="M3S07" onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'transfers_flow') {
    return (
      <BackPage>
        <TransfersFlow scope={allWarehouses} can={activeCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'staff') {
    return (
      <BackPage>
        <StaffFlow scope={allWarehouses} can={activeCan} initialScreen="Staff" onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'reports') {
    return (
      <View style={{ flex: 1 }}>
        <BackPage>
          <ReportsScreen
            scope={allWarehouses}
            can={adminCan}
            canExport={true}
            onNavigateToNotifications={() => setActiveSubScreen('notifications')}
            onBack={() => setActiveSubScreen(null)}
          />
        </BackPage>
        <View style={{ display: 'none' }}>
          <BackPage>
            <AdminReportsMainScreen
              onBack={() => setActiveSubScreen(null)}
              onOpenPLReport={() => {}}
              onOpenFarmerPerformanceReport={() => {}}
              onOpenWarehouseOpsReport={() => {}}
              onOpenAnalyticsDashboard={() => {}}
            />
          </BackPage>
        </View>
      </View>
    );
  }

  if (activeSubScreen === 'reports_main') {
    if (activeReportsSub === 'analytics') {
      return (
        <BackPage>
          <AnalyticsDashboardScreen onBack={() => setActiveReportsSub(null)} />
        </BackPage>
      );
    }
    if (activeReportsSub === 'pl') {
      return (
        <BackPage>
          <PLStatementScreen onBack={() => setActiveReportsSub(null)} />
        </BackPage>
      );
    }
    if (activeReportsSub === 'farmerPerformance') {
      return (
        <BackPage>
          <FarmerPerformanceReportScreen onBack={() => setActiveReportsSub(null)} />
        </BackPage>
      );
    }
    if (activeReportsSub === 'warehouseOps') {
      return (
        <BackPage>
          <WarehouseOpsReportScreen onBack={() => setActiveReportsSub(null)} />
        </BackPage>
      );
    }
    if (activeReportsSub === 'allRecent') {
      return (
        <BackPage>
          <AllRecentReportsScreen
            onBack={() => setActiveReportsSub(null)}
            onOpenPLReport={() => setActiveReportsSub('pl')}
            onOpenFarmerPerformanceReport={() => setActiveReportsSub('farmerPerformance')}
            onOpenWarehouseOpsReport={() => setActiveReportsSub('warehouseOps')}
          />
        </BackPage>
      );
    }
    if (activeReportsSub === 'builder') {
      return (
        <BackPage>
          <ReportBuilderScreen
            onBack={() => setActiveReportsSub(null)}
            onGenerate={(type) => {
              if (type === 'pl') setActiveReportsSub('pl');
              else if (type === 'farmer') setActiveReportsSub('farmerPerformance');
              else if (type === 'warehouse') setActiveReportsSub('warehouseOps');
            }}
          />
        </BackPage>
      );
    }
    if (activeReportsSub === 'alerts') {
      return (
        <BackPage>
          <SystemAlertsScreen onBack={() => setActiveReportsSub(null)} />
        </BackPage>
      );
    }
    if (activeReportsSub === 'announcements') {
      return (
        <BackPage>
          <AnnouncementsScreen onBack={() => setActiveReportsSub(null)} />
        </BackPage>
      );
    }
    if (activeReportsSub === 'operational') {
      return (
        <BackPage>
          <ReportsScreen
            scope={allWarehouses}
            can={adminCan}
            canExport={true}
            onNavigateToNotifications={() => setActiveSubScreen('notifications')}
            onBack={() => setActiveReportsSub(null)}
          />
        </BackPage>
      );
    }

    return (
      <BackPage>
        <AdminReportsMainScreen
          onBack={() => {
            setActiveReportsSub(null);
            setActiveSubScreen(null);
          }}
          onOpenPLReport={() => setActiveReportsSub('pl')}
          onOpenFarmerPerformanceReport={() => setActiveReportsSub('farmerPerformance')}
          onOpenWarehouseOpsReport={() => setActiveReportsSub('warehouseOps')}
          onOpenAnalyticsDashboard={() => setActiveReportsSub('analytics')}
          onOpenOperationalReports={() => setActiveSubScreen('reports')}
          onOpenReportBuilder={() => setActiveReportsSub('builder')}
          onOpenAllRecentReports={() => setActiveReportsSub('allRecent')}
          onOpenSystemAlerts={() => setActiveReportsSub('alerts')}
          onOpenAnnouncements={() => setActiveReportsSub('announcements')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'settings') {
    return (
      <BackPage>
        <ProfileFlow
          scope={allWarehouses}
          can={adminCan}
          role="SUPER_ADMIN"
          subtitle="Super Admin · All Warehouses"
          initialScreen={profileInitialScreen}
          onBack={() => setActiveSubScreen(null)}
          onLogout={onSignOut}
          onSwitchRole={onSwitchRole}
        />
      </BackPage>
    );
  }

  // Staff & Admin Accounts module (directory, detail, create/edit, matrix, security logs, requests).
  // Recent Activity is the system audit log (the same GET /admin/audit-log rows Home previews), not
  // the Staff & Admin Accounts activity screen it used to open: a row opens its own detail there.
  if (activeSubScreen === 'audit_log') {
    return (
      <BackPage>
        <SystemSettingsFlow
          can={activeCan}
          role="SUPER_ADMIN"
          initialScreen="audit_logs"
          initialLog={auditEntry ?? undefined}
          onBack={() => {
            setAuditEntry(null);
            setActiveSubScreen(null);
          }}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'manage_admins' || activeSubScreen === 'create_admin' || activeSubScreen === 'admin_activity') {
    return (
      <BackPage>
        <AdminAccountsFlow
          can={activeCan}
          initialScreen={activeSubScreen === 'create_admin' ? 'create' : activeSubScreen === 'admin_activity' ? 'activity' : 'directory'}
          onBack={() => setActiveSubScreen(null)}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'approval_inbox') {
    return (
      <BackPage>
        <ApprovalsFlow can={adminCan} onBack={() => setActiveSubScreen(null)} />
      </BackPage>
    );
  }

  if (activeSubScreen === 'approval_payout_detail') {
    return (
      <BackPage>
        <ApprovalDetailPayoutScreen
          payoutId={selectedPayoutId ?? undefined}
          can={adminCan}
          onBack={() => setActiveSubScreen('finance_business_overview')}
          onDecided={() => setActiveSubScreen('finance_business_overview')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'work_queue') {
    return (
      <BackPage>
        <WorkQueueScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
          onOpenOrders={() => setActiveSubScreen('orders')}
          onOpenReceiving={() => setActiveSubScreen('purchase_orders')}
          onOpenReturns={() => setActiveSubScreen('finance_flow')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'alert_thresholds') {
    return (
      <BackPage>
        <AlertThresholdsScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
          onAddThreshold={() => {
            setSelectedThresholdData(undefined);
            setActiveSubScreen('compliance_tier_thresholds');
          }}
          onEditThreshold={(item) => {
            setSelectedThresholdData(item);
            setActiveSubScreen('compliance_tier_thresholds');
          }}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'compliance_tier_thresholds') {
    return (
      <BackPage>
        <ComplianceTierThresholdsScreen
          initialData={selectedThresholdData}
          can={adminCan}
          onBack={() => setActiveSubScreen('alert_thresholds')}
          onSave={() => setActiveSubScreen('alert_thresholds')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'fair_price_ceiling') {
    return (
      <BackPage>
        <FairPriceCeilingScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
          onNavigateToRetailPricing={() => setActiveSubScreen('retail_pricing')}
          onNavigateToHistory={() => setActiveSubScreen('pricing_flow')}
          onBulkUpdate={() => setActiveSubScreen('bulk_price_update')}
          onUpdatePrice={(selection) => {
            setSelectedFairPrice(selection && 'cropId' in selection ? selection : undefined);
            setActiveSubScreen('update_fair_price');
          }}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'update_fair_price') {
    return (
      <BackPage>
        <UpdateFairPriceScreen
          can={adminCan}
          selection={selectedFairPrice}
          onBack={() => setActiveSubScreen('fair_price_ceiling')}
          onSaved={() => setActiveSubScreen('fair_price_ceiling')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'bulk_price_update') {
    return (
      <BackPage>
        <BulkPriceUpdateScreen
          can={adminCan}
          onBack={() => setActiveSubScreen('fair_price_ceiling')}
          onApplied={() => setActiveSubScreen('fair_price_ceiling')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'retail_pricing') {
    return (
      <BackPage>
        <RetailPricingScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
          onEditRetailPrice={(row) => {
            setSelectedRetailRow(row);
            setActiveSubScreen('edit_retail_price');
          }}
          onCreateRetailPrice={() => {
            setSelectedRetailRow(undefined);
            setActiveSubScreen('edit_retail_price');
          }}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'edit_retail_price') {
    return (
      <BackPage>
        <EditRetailPriceScreen
          can={adminCan}
          row={selectedRetailRow}
          onBack={() => setActiveSubScreen('retail_pricing')}
          onSaveSuccess={() => setActiveSubScreen('retail_pricing')}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'schedule_market') {
    return (
      <BackPage>
        <ScheduleMarketOpenCloseScreen
          can={activeCan}
          initialMode={scheduleEdit?.mode === 'CLOSE' ? 'close' : 'open'}
          initialDate={scheduleEdit?.scheduleDate}
          initialTime={scheduleEdit?.scheduleTime}
          initialRepeat={scheduleEdit?.repeatRule}
          initialNotes={scheduleEdit?.notes ?? undefined}
          replaceMembers={scheduleEdit?.members}
          onBack={() => {
            setScheduleEdit(undefined);
            setActiveSubScreen(null);
          }}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'payout_processing') {
    return (
      <BackPage>
        <PayoutProcessingScreen
          onBack={() => setActiveSubScreen(null)}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'finance_flow') {
    return (
      <BackPage>
        <FinanceManagementFlow
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'profit_loss') {
    return (
      <BackPage>
        <ProfitLossScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'payment_methods') {
    return (
      <BackPage>
        <PaymentMethodsScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
        />
      </BackPage>
    );
  }

  if (activeSubScreen === 'finance_business_overview') {
    return (
      <BackPage>
        <FinanceBusinessOverviewScreen
          can={adminCan}
          onBack={() => setActiveSubScreen(null)}
          onSelectPayout={(payoutId) => {
            setSelectedPayoutId(payoutId);
            setActiveSubScreen('approval_payout_detail');
          }}
          onNavigateSubScreen={(sub) => {
            if (sub === 'payout_processing') setActiveSubScreen('payout_processing');
            else if (sub === 'reports_main') setActiveSubScreen('reports_main');
            else if (sub === 'finance_flow') setActiveSubScreen('finance_flow');
            else if (sub === 'payment_methods') setActiveSubScreen('payment_methods');
            else if (sub === 'pl_statement') setActiveSubScreen('profit_loss');
          }}
        />
      </BackPage>
    );
  }

  // ─── Main Tabs Rendering ───────────────────────────────────────────────────

  // Tab 2: Farmers (Consolidated FarmerManagementFlow)
  if (activeTab === 'Farmers' && canOpenFarmers(adminCan)) {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.tabContainer}>
          <BackPage>
            <FarmerManagementFlow
              can={adminCan}
              role="SUPER_ADMIN"
              initialTab={farmerInitialTab}
              userScope={farmerUserScope}
              onBack={() => setActiveTab('Overview')}
              onSubViewChange={setFarmerSubView}
              onOpenApprovalInbox={() => setActiveSubScreen('approval_inbox')}
              onNavigateTab={(tab: string) => {
                if (tab === 'Dashboard' || tab === 'Home') setActiveTab('Overview');
                else if (tab === 'Farmers') {
                  setFarmerInitialTab('farmers');
                  setFarmerSubView('overview');
                  setActiveTab('Farmers');
                }
                else if (tab === 'Reports') setActiveSubScreen('reports_main');
                else if (tab === 'Profile') setActiveTab('Menu');
              }}
            />
          </BackPage>
        </View>
        {farmerSubView === 'overview' ? renderBottomTabBar(activeTab, handleSelectTab) : null}
      </SafeAreaView>
    );
  }

  // Tab 3: Warehouse & Operations (Direct Inventory Overview)
  if (activeTab === 'Warehouse') {
    if (warehouseModule === 'transfers') {
      return (
        <SafeAreaView style={styles.container}>
          <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
          <View style={styles.tabContainer}>
            <BackPage>
              <TransfersFlow
                scope={allWarehouses}
                can={activeCan}
                onBack={() => setWarehouseModule('admin')}
              />
            </BackPage>
          </View>
        </SafeAreaView>
      );
    }
    if (warehouseModule === 'inventory') {
      return (
        <SafeAreaView style={styles.container}>
          <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
          <View style={styles.tabContainer}>
            <BackPage>
              <InventoryFlow
                scope={inventoryScope}
                can={activeCan}
                initialScreen={inventoryInitialScreen}
                onInitiateTransfer={() => setWarehouseModule('transfers')}
                onBack={() => setWarehouseModule('admin')}
              />
            </BackPage>
          </View>
        </SafeAreaView>
      );
    }
    if (warehouseModule === 'staff') {
      return (
        <SafeAreaView style={styles.container}>
          <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
          <View style={styles.tabContainer}>
            <BackPage>
              <StaffFlow
                scope={allWarehouses}
                can={activeCan}
                role="SUPER_ADMIN"
                initialScreen="Staff"
                onBack={() => setWarehouseModule('admin')}
              />
            </BackPage>
          </View>
        </SafeAreaView>
      );
    }
    // Default: Direct Inventory & Warehouse Screen (AdminOperationsOverviewScreen)
    return (
      <SafeAreaView style={styles.container}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.tabContainer}>
          <BackPage>
            <AdminOperationsOverviewScreen
              initialViewMode="warehouses"
              can={activeCan}
              onBack={() => setActiveTab('Overview')}
              onNavigateToStockLedger={(whId) => {
                setInventoryScope(whId ? { warehouseId: whId } : allWarehouses);
                setInventoryInitialScreen('M3S07');
                setWarehouseModule('inventory');
              }}
              onNavigateToStockVerification={(whId) => {
                setInventoryScope(whId ? { warehouseId: whId } : allWarehouses);
                setInventoryInitialScreen('M3S10');
                setWarehouseModule('inventory');
              }}
              onNavigateToTransfers={() => {
                setWarehouseModule('transfers');
              }}
              onSelectWarehouse={(whId) => {
                setInventoryScope(whId ? { warehouseId: whId } : allWarehouses);
                setInventoryInitialScreen('M3S01');
                setWarehouseModule('inventory');
              }}
              onExportReports={() => {
                setActiveSubScreen('reports_main');
              }}
              onNotifications={() => {
                setActiveSubScreen('notifications');
              }}
            />
          </BackPage>
        </View>
        {warehouseModule === 'admin' ? renderBottomTabBar(activeTab, handleSelectTab) : null}
      </SafeAreaView>
    );
  }

  // Tab 4: Finance (Accounts & Finance Dashboard)
  if (activeTab === 'Finance') {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.tabContainer}>
          <BackPage>
            <FinanceManagementFlow
              can={adminCan}
              showBackButton={true}
              onBack={() => setActiveTab('Overview')}
              onTabChange={(tab) => {
                setActiveTab(tab as any);
              }}
              onSubScreenChange={setFinanceSubScreen}
            />
          </BackPage>
        </View>
        {financeSubScreen === 'overview' ? renderBottomTabBar(activeTab, handleSelectTab) : null}
      </SafeAreaView>
    );
  }

  // Tab 5: More Menu
  if (activeTab === 'Menu') {
    return (
      <SafeAreaView style={styles.container}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.tabContainer}>
          <BackPage>
            <SuperAdminMoreScreen
              can={adminCan}
              onBack={() => setActiveTab('Overview')}
              onNavigateProduce={() => setActiveSubScreen('produce_control')}
              onNavigateAudit={() => setActiveSubScreen('audit_management')}
              {...(onNavigate ? { onNavigateInputsPest: () => setActiveSubScreen('inputs_pest') } : {})}
              onNavigateMarketPricing={() => setActiveSubScreen('pricing_flow')}
              onNavigatePurchases={() => setActiveSubScreen('purchase_orders')}
              onNavigateAllocation={() => setActiveSubScreen('allocation')}
              onNavigateSalesOrders={() => setActiveSubScreen('orders')}
              onNavigateCustomers={() => setActiveSubScreen('customers')}
              onNavigateStaff={() => setActiveSubScreen('staff')}
              onNavigateAdminAccounts={() => setActiveSubScreen('manage_admins')}
              {...(onNavigate ? { onNavigateCommunity: () => setActiveSubScreen('community') } : {})}
              {...(onNavigate ? { onNavigateZoneManagement: () => setActiveSubScreen('zone_management') } : {})}
              onNavigateNotifications={() => setActiveSubScreen('notifications')}
              onNavigateReports={() => setActiveSubScreen('reports')}
              onNavigateSettings={() => {
                setProfileInitialScreen('Settings');
                setActiveSubScreen('settings');
              }}
              onLogout={onSignOut}
              onSwitchDashboard={() => setActiveSubScreen('switch_dashboard')}
            />
          </BackPage>
        </View>
        {renderBottomTabBar(activeTab, handleSelectTab)}
      </SafeAreaView>
    );
  }

  // ─── Tab 1: Overview Dashboard ─────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <ScrollView style={styles.scrollContent} contentContainerStyle={styles.scrollInner} showsVerticalScrollIndicator={false}>
        {/* Top Header */}
        {renderHeader(
          t('superAdminDashboard.title'),
          tohfaDateStamp(new Date()),
          home.unreadBadge,
          () => setActiveSubScreen('notifications'),
          () => {
            setProfileInitialScreen('UserProfile');
            setActiveSubScreen('settings');
          },
          headerSearchQuery,
          setHeaderSearchQuery,
          saSearchResults,
        )}

        {meStatus === 'error' ? <AdminSessionErrorBanner onRetry={retryMe} /> : null}
        <View style={styles.mainContent}>
          {/* 1. Operational Hero & Live Weather Card */}
          <AdminHomeHeroCard
            phase={adminDayPhase(new Date())}
            phaseLabel={adminPhaseBadge(new Date())}
            greeting={t(adminGreetingKey(new Date()), { name: greetingNameText(user?.fullName, meStatus) })}
            subtitle={adminPhaseSubtitle(new Date())}
            weather={home.weather}
            hubs={home.weatherHubs}
            activeHubId={home.activeWeatherHubId}
            onSelectHub={home.onSelectWeatherHub}
            onRefreshWeather={home.refreshWeather}
            isWeatherRefreshing={home.isWeatherLoading}
            lastUpdatedText={home.lastUpdated}
            onRefresh={home.refresh}
            isRefreshing={home.isWeatherLoading}
            refreshAccessibilityLabel={t('homeDashboards.sa.refresh')}
            refreshTestID="superAdminDashboard.refresh"
            weatherTestID="superAdminDashboard.weatherStrip"
          />

          {/* ─── Platform KPIs (8 Cards) ─── */}
          <OverviewCardsGrid style={styles.kpiGrid}>
            {[
              {
                title: t('superAdminDashboard.kpi.totalFarmers'),
                value: home.kpis.totalFarmers,
                icon: <NavFarmersIcon size={20} color={adminColors.brand} />,
                onPress: () => {
                  setFarmerInitialTab('farmers');
                  setFarmerSubView('overview');
                  setActiveTab('Farmers');
                },
              },
              {
                title: t('superAdminDashboard.kpi.pendingApplications'),
                value: home.kpis.pendingApplications,
                icon: <ClipboardListIcon size={20} color={adminColors.warning.text} />,
                tone: 'warning' as const,
                onPress: () => {
                  setFarmerInitialTab('applications');
                  setFarmerSubView('applications');
                  setActiveTab('Farmers');
                },
              },
              {
                title: t('superAdminDashboard.kpi.activeFarmers'),
                value: home.kpis.activeFarmers,
                icon: <NavFarmersIcon size={20} color={adminColors.success.text} />,
                tone: 'success' as const,
                onPress: () => {
                  setFarmerInitialTab('farmers');
                  setFarmerSubView('overview');
                  setActiveTab('Farmers');
                },
              },
              {
                title: t('superAdminDashboard.kpi.deactivatedFarmers'),
                value: home.kpis.deactivatedFarmers,
                icon: <TrashIcon size={20} color={adminColors.danger.text} />,
                tone: 'danger' as const,
                onPress: () => {
                  setFarmerInitialTab('farmers');
                  setFarmerSubView('overview');
                  setActiveTab('Farmers');
                },
              },
              {
                title: t('superAdminDashboard.kpi.pendingListings'),
                value: home.kpis.pendingListings,
                icon: <NavWarehouseIcon size={20} color={adminColors.warning.text} />,
                tone: 'warning' as const,
                onPress: () => setActiveSubScreen('approval_inbox'),
              },
              {
                title: t('superAdminDashboard.kpi.activeAudits'),
                value: home.kpis.activeAudits,
                icon: <ClipboardListIcon size={20} color={adminColors.brand} />,
                onPress: () => setActiveSubScreen('audit_management'),
              },
              {
                title: t('superAdminDashboard.kpi.totalCustomers'),
                value: home.kpis.totalCustomers,
                icon: <StoreIcon size={20} color={adminColors.brand} />,
                onPress: () => setActiveSubScreen('customers'),
              },
              {
                title: t('superAdminDashboard.kpi.staffAndAdmins'),
                value: home.kpis.staffAndAdmins,
                icon: <UserAvatarIcon size={20} color={adminColors.brand} />,
                onPress: () => setActiveSubScreen('manage_admins'),
              },
            ].map((kpi) => (
              <OverviewDashboardCard
                key={kpi.title}
                value={kpi.value}
                title={kpi.title}
                icon={kpi.icon}
                tone={kpi.tone ?? 'default'}
                onPress={kpi.onPress}
              />
            ))}
          </OverviewCardsGrid>

          {/* ─── Market Control Card (BR-296): one global control over every active warehouse ─── */}
          <MarketControlCard
            can={activeCan}
            onOpenSchedule={(edit) => {
              setScheduleEdit(edit);
              setActiveSubScreen('schedule_market');
            }}
          />

          {/* ─── Quick Access Grid ─── */}
          <OverviewSectionHeader title={t('superAdminDashboard.section.quickAccess')} />
          <OverviewCardsGrid style={styles.quickAccessGrid}>
            <OverviewActionCard
              title="Configure Allocation"
              icon={<PieChartIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('allocation')}
            />
            <OverviewActionCard
              title="Approval Inbox"
              icon={<InboxTrayIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('approval_inbox')}
            />
            <OverviewActionCard
              title="Manage Transfers"
              icon={<SwitchArrowsIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('transfers_flow')}
            />
            <OverviewActionCard
              title="Work Queue"
              icon={<ClipboardListIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('work_queue')}
            />
            <OverviewActionCard
              title="Create Admin"
              icon={<UserPlusIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('create_admin')}
            />
            <OverviewActionCard
              title="Alert Thresholds"
              icon={<FilterSlidersIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('alert_thresholds')}
            />
            <OverviewActionCard
              title="Fair Prices"
              icon={<FairPriceIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('fair_price_ceiling')}
            />
            <OverviewActionCard
              title="Manage Retail Prices"
              icon={<CashBillIcon size={20} color={adminColors.brandDeep} />}
              onPress={() => setActiveSubScreen('retail_pricing')}
            />
          </OverviewCardsGrid>

          {/* ─── Work Queue ─── */}
          <OverviewSectionHeader
            title={t('superAdminDashboard.section.workQueue')}
            actionLabel="View All"
            onAction={() => setActiveSubScreen('work_queue')}
          />
          {home.workQueue.length > 0 ? (
            <View style={styles.workQueueList} testID="superAdminDashboard.workQueueList">
              {home.workQueue.map((item) => (
                <OverviewQueueCard
                  key={item.itemKey}
                  title={item.title}
                  badgeLabel={item.badgeLabel}
                  badgeStatus={item.badgeStatus}
                  accentTone={item.accentTone}
                  meta={item.meta}
                  viewDetailsLabel={t('superAdminDashboard.viewDetails')}
                  onPress={() => setActiveSubScreen('work_queue')}
                />
              ))}
            </View>
          ) : (
            <TouchableOpacity
              style={styles.fullActionBoxCard}
              onPress={() => setActiveSubScreen('work_queue')}
              activeOpacity={0.75}
              accessibilityRole="button"
              testID="superAdminDashboard.workQueueCard"
            >
              <View style={styles.fullActionIconBox}>
                <ClipboardListIcon size={18} color={adminColors.brand} />
              </View>
              <Text style={styles.fullActionText}>{t('homeDashboards.sa.workQueue.notLoaded')}</Text>
              <ChevronRightIcon size={18} color={adminColors.brandDeep} />
            </TouchableOpacity>
          )}

          {/* ─── Approval Inbox ─── */}
          <OverviewSectionHeader
            title={t('superAdminDashboard.section.approvalInbox')}
            actionLabel="View All"
            onAction={() => setActiveSubScreen('approval_inbox')}
          />
          {home.approvals.length > 0 ? (
            <View style={styles.approvalInboxList} testID="superAdminDashboard.approvalInboxList">
              {home.approvals.map((item) => (
                <OverviewApprovalCard
                  key={`${item.type}-${item.id}`}
                  category={item.category}
                  title={item.title}
                  meta={item.meta}
                  badgeLabel={item.badgeLabel}
                  statusTone={item.statusTone}
                  onPress={() => setActiveSubScreen('approval_inbox')}
                />
              ))}
            </View>
          ) : (
            <TouchableOpacity
              style={styles.fullActionBoxCard}
              onPress={() => setActiveSubScreen('approval_inbox')}
              activeOpacity={0.75}
              accessibilityRole="button"
              testID="superAdminDashboard.approvalInboxCard"
            >
              <View style={styles.fullActionIconBox}>
                <InboxTrayIcon size={18} color={adminColors.brand} />
              </View>
              <Text style={styles.fullActionText}>{t('homeDashboards.sa.approvalInbox.notLoaded')}</Text>
              <ChevronRightIcon size={18} color={adminColors.brandDeep} />
            </TouchableOpacity>
          )}

          {/* ─── Recent Activity ─── */}
          <OverviewSectionHeader
            title={t('superAdminDashboard.section.recentActivity')}
            actionLabel="View All"
            onAction={() => openAuditLog()}
          />
          {home.recentActivity.length > 0 ? (
            <View style={styles.activityCard} testID="superAdminDashboard.recentActivityList">
              {home.recentActivity.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.activityItemRow}
                  onPress={() => openAuditLog(item.entry)}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  testID={`superAdminDashboard.activityRow.${item.id}`}
                >
                  <View style={styles.activityDot} />
                  <View style={styles.activityTextCol}>
                    <Text style={styles.activityTitle} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.activityTime} numberOfLines={1}>
                      {item.meta}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          ) : (
            <TouchableOpacity
              style={styles.fullActionBoxCard}
              onPress={() => openAuditLog()}
              activeOpacity={0.75}
              accessibilityRole="button"
              testID="superAdminDashboard.recentActivityCard"
            >
              <View style={styles.fullActionIconBox}>
                <BellIcon size={18} color={adminColors.brand} />
              </View>
              <Text style={styles.fullActionText}>{t('homeDashboards.sa.activity.notLoaded')}</Text>
              <ChevronRightIcon size={18} color={adminColors.brandDeep} />
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>

      {/* Bottom Navigation Bar */}
      {renderBottomTabBar(activeTab, handleSelectTab)}
    </SafeAreaView>
  );
}

// ─── Home figures ─────────────────────────────────────────────────────────────

interface SuperAdminHomeData {
  kpis: SaHomeKpiValues;
  lastUpdated: string;
  unreadBadge: string | null;
  workQueue: SaHomeWorkItem[];
  approvals: SaHomeApprovalItem[];
  recentActivity: SaHomeActivityItem[];
  weather: AdminWeatherDisplay;
  weatherHubs: readonly { id: string; label: string }[];
  activeWeatherHubId: string;
  onSelectWeatherHub: (hubId: string) => void;
  refreshWeather: () => void;
  isWeatherLoading: boolean;
  refresh: () => void;
}

/**
 * The Home tab's reads (sources and codes: superAdminHomeFigures.ts). Each is
 * enabled only when `can` grants its route's x-permission, so a role without
 * it fires nothing and its card shows the dash. A read that has not succeeded
 * (loading, failed, refused) contributes nothing: never a stale or default value.
 */
function useSuperAdminHomeData(can: Can): SuperAdminHomeData {
  const summaryAllowed = can('farmer.profile.view_all');
  const customersAllowed = can('customer.list.view');
  const staffListAllowed = can('admin.staff.list_view');
  const listingsAllowed = can('listing.queue.view_pending');
  const unreadAllowed = can('notification.own.view');
  const tasksAllowed = can('task.own.view');
  const approvalsAllowed = can('admin.approvals.view');
  const auditAllowed = can('auditlog.view');

  // Same key as farmerHooks.useFarmerSummary(undefined), so the cache is shared.
  const summary = useAdminQuery(['admin', 'farmers', 'summary', 'all'], (signal) => getFarmerSummary(signal), {
    enabled: summaryAllowed,
  });
  // limit 1: only `summary.total` (the whole visible set) is read, never the page.
  const customers = useAdminQuery(['admin', 'customers', 'homeTotal'], (signal) => listCustomers({ limit: 1 }, signal), {
    enabled: customersAllowed,
  });
  // Staff & Admins: active admin accounts (limit 1: only `summary.total` is read) + the active staff roster.
  const adminAccounts = useAdminQuery(
    ['admin', 'accounts', 'homeTotal'],
    (signal) => listAdminAccounts({ status: 'ACTIVE', limit: 1 }, signal),
    { enabled: staffListAllowed },
  );
  const staffRoster = useAdminQuery(['admin', 'staff', 'homeTotal'], (signal) => countActiveStaff(signal), {
    enabled: staffListAllowed,
  });
  const listings = useListingQueue(undefined, { enabled: listingsAllowed });
  // Same key as notifications' useUnreadNotificationCount, so the bell and the list agree.
  const unread = useAdminQuery(
    adminKeys.scoped('notifications', undefined, { count: 'unread' }),
    (signal) => listNotifications({ limit: 1, unreadOnly: true }, signal),
    { enabled: unreadAllowed },
  );
  const workQueueQuery = useAdminQuery(
    adminKeys.scoped('tasks', undefined, { view: 'saHome', state: 'open', limit: SA_HOME_PREVIEW_LIMIT }),
    (signal) => listTasks({ state: 'open', limit: SA_HOME_PREVIEW_LIMIT }, signal),
    { enabled: tasksAllowed },
  );
  const approvalsQuery = useAdminQuery(
    adminKeys.scoped('approvals', undefined, { view: 'saHome', status: 'pending', limit: SA_HOME_PREVIEW_LIMIT }),
    (signal) => listApprovals({ status: 'pending', limit: SA_HOME_PREVIEW_LIMIT }, signal),
    { enabled: approvalsAllowed },
  );
  const activityQuery = useAdminQuery(
    adminKeys.scoped('auditLog', undefined, { view: 'saHome', limit: SA_HOME_PREVIEW_LIMIT }),
    (signal) => listAuditLog({ limit: SA_HOME_PREVIEW_LIMIT }, signal),
    { enabled: auditAllowed },
  );
  const [weatherHubId, setWeatherHubId] = useState<string>(WEATHER_HUB_COORDS[0].id);
  const activeHub = WEATHER_HUB_COORDS.find((h) => h.id === weatherHubId) ?? WEATHER_HUB_COORDS[0];
  const weatherQuery = useAdminWeather({ latitude: activeHub.latitude, longitude: activeHub.longitude });

  const summaryOk = summaryAllowed && summary.status === 'success';
  const customersOk = customersAllowed && customers.status === 'success';
  const tasksOk = tasksAllowed && workQueueQuery.status === 'success';
  const approvalsOk = approvalsAllowed && approvalsQuery.status === 'success';
  const auditOk = auditAllowed && activityQuery.status === 'success';
  const kpis = saHomeKpiValues({
    farmerSummary: summaryOk ? summary.data : undefined,
    customerTotal: customersOk ? customers.data.summary.total : undefined,
    adminTotal: staffListAllowed && adminAccounts.status === 'success' ? adminAccounts.data.summary.total : undefined,
    staffTotal: staffListAllowed && staffRoster.status === 'success' ? (staffRoster.data ?? undefined) : undefined,
    pendingListings: listingsAllowed ? exactCount(listings) : null,
  });
  const updatedAt = [
    summaryOk ? summary.dataUpdatedAt : 0,
    customersOk ? customers.dataUpdatedAt : 0,
    tasksOk ? workQueueQuery.dataUpdatedAt : 0,
    approvalsOk ? approvalsQuery.dataUpdatedAt : 0,
    auditOk ? activityQuery.dataUpdatedAt : 0,
  ];

  return {
    kpis,
    lastUpdated: lastUpdatedText(updatedAt),
    unreadBadge: unreadAllowed && unread.status === 'success' ? unreadBadgeText(unread.data.unreadCount) : null,
    workQueue: tasksOk ? saHomeWorkItems(workQueueQuery.data.items) : [],
    approvals: approvalsOk ? saHomeApprovalItems(approvalsQuery.data.items) : [],
    recentActivity: auditOk ? saHomeActivityItems(activityQuery.data.items) : [],
    weather: adminWeatherDisplay(weatherQuery.weather, activeHub.label),
    weatherHubs: WEATHER_HUB_COORDS,
    activeWeatherHubId: activeHub.id,
    onSelectWeatherHub: setWeatherHubId,
    refreshWeather: weatherQuery.refresh,
    isWeatherLoading: weatherQuery.isLoading,
    // refetch() ignores `enabled`, so only the permitted reads are refetched.
    refresh: () => {
      if (summaryAllowed) void summary.refetch();
      if (customersAllowed) void customers.refetch();
      if (listingsAllowed) listings.refresh();
      if (unreadAllowed) void unread.refetch();
      if (tasksAllowed) void workQueueQuery.refetch();
      if (approvalsAllowed) void approvalsQuery.refetch();
      if (auditAllowed) void activityQuery.refetch();
      weatherQuery.refresh();
    },
  };
}

// ─── Reusable Render Helpers ──────────────────────────────────────────────────

function renderHeader(
  titleText: string,
  dateStamp: string,
  unreadBadge: string | null,
  onNavigateNotifications: () => void,
  onNavigateProfile: () => void,
  searchQuery?: string,
  onChangeSearchQuery?: (next: string) => void,
  searchResults?: readonly AdminHeaderSearchResult[],
) {
  return (
    <AdminHomeBanner
      title={titleText}
      dateText={dateStamp}
      icon={<ShieldIcon size={20} color={adminColors.onBrand} />}
      unreadBadgeText={unreadBadge}
      onPressNotifications={onNavigateNotifications}
      onPressProfile={onNavigateProfile}
      notificationsAccessibilityLabel="Notifications"
      profileAccessibilityLabel="Profile"
      searchQuery={searchQuery}
      onChangeSearchQuery={onChangeSearchQuery}
      searchPlaceholder={onChangeSearchQuery ? t('homeDashboards.sa.searchPlaceholder') : undefined}
      searchTestID="superAdminDashboard.header.searchInput"
      searchResults={searchResults}
    />
  );
}

function renderBottomTabBar(
  activeTab: SuperAdminTab,
  onSelectTab: (tab: SuperAdminTab) => void,
) {
  return (
    <View style={styles.bottomBar}>
      <TouchableOpacity
        testID="saShell.tab.Overview"
        style={styles.bottomTabItem}
        onPress={() => onSelectTab('Overview')}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityLabel="Home"
      >
        <NavHomeIcon
          size={20}
          color={activeTab === 'Overview' ? adminColors.brand : adminColors.muted}
        />
        <Text
          style={[
            styles.bottomTabLabel,
            activeTab === 'Overview' && styles.bottomTabLabelActive,
          ]}
        >
          {t('superAdminDashboard.tab.home')}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        testID="saShell.tab.Farmers"
        style={styles.bottomTabItem}
        onPress={() => onSelectTab('Farmers')}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityLabel="Farmers"
      >
        <NavFarmersIcon
          size={20}
          color={activeTab === 'Farmers' ? adminColors.brand : adminColors.muted}
        />
        <Text
          style={[
            styles.bottomTabLabel,
            activeTab === 'Farmers' && styles.bottomTabLabelActive,
          ]}
        >
          {t('superAdminDashboard.tab.farmers')}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        testID="saShell.tab.Warehouse"
        style={styles.bottomTabItem}
        onPress={() => onSelectTab('Warehouse')}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityLabel="Warehouse"
      >
        <NavWarehouseIcon
          size={20}
          color={activeTab === 'Warehouse' ? adminColors.brand : adminColors.muted}
        />
        <Text
          style={[
            styles.bottomTabLabel,
            activeTab === 'Warehouse' && styles.bottomTabLabelActive,
          ]}
        >
          {t('superAdminDashboard.tab.warehouse')}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        testID="saShell.tab.Finance"
        style={styles.bottomTabItem}
        onPress={() => onSelectTab('Finance')}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityLabel="Finance"
      >
        <NavFinanceIcon
          size={20}
          color={activeTab === 'Finance' ? adminColors.brand : adminColors.muted}
        />
        <Text
          style={[
            styles.bottomTabLabel,
            activeTab === 'Finance' && styles.bottomTabLabelActive,
          ]}
        >
          {t('superAdminDashboard.tab.finance')}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        testID="saShell.tab.Menu"
        style={styles.bottomTabItem}
        onPress={() => onSelectTab('Menu')}
        activeOpacity={0.75}
        accessibilityRole="tab"
        accessibilityLabel="Menu"
      >
        <NavMenuIcon
          size={20}
          color={activeTab === 'Menu' ? adminColors.brand : adminColors.muted}
        />
        <Text
          style={[
            styles.bottomTabLabel,
            activeTab === 'Menu' && styles.bottomTabLabelActive,
          ]}
        >
          {t('superAdminDashboard.tab.menu')}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

// ─── Theme-Derived Stylesheet ─────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: adminColors.brand,
  },
  tabContainer: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollContent: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollInner: {
    paddingBottom: adminSpacing.xl,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: 14,
    paddingBottom: adminSpacing.lg,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeftCol: {
    flex: 1,
    justifyContent: 'center',
  },
  headerBrandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    gap: adminSpacing.xs,
  },
  headerBrandText: {
    ...adminType.title,
    color: adminColors.onBrand,
    fontWeight: '800',
    fontSize: 18,
    letterSpacing: 0.2,
  },
  headerDateText: {
    ...adminType.rowMeta,
    color: adminColors.onBrand,
    opacity: 0.9,
    fontSize: 12,
    fontWeight: '500',
  },
  headerIconsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  headerIconButton: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.full,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  notificationDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: adminColors.danger.text,
    borderRadius: adminRadius.full,
    minWidth: 16,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  notificationDotText: {
    color: adminColors.onBrand,
    fontSize: 10,
    fontWeight: '800',
  },
  mainContent: {
    paddingHorizontal: adminSpacing.md,
    marginTop: adminSpacing.md,
  },
  greetingCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.lg,
    paddingBottom: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  greetingTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  greetingTitle: {
    ...adminType.title,
    color: adminColors.ink,
    fontSize: 18,
    fontWeight: '800',
    flex: 1,
    marginRight: adminSpacing.sm,
  },
  roleBadgePill: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: 5,
    flexShrink: 0,
    alignSelf: 'center',
  },
  roleBadgeText: {
    ...adminType.caption,
    color: adminColors.onBrand,
    fontWeight: '700',
    fontSize: 11,
    letterSpacing: 0.3,
  },
  greetingSubTitle: {
    ...adminType.body,
    color: adminColors.muted,
    fontSize: 13,
    marginBottom: 2,
  },
  greetingDateStamp: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    fontSize: 12,
    marginBottom: adminSpacing.md,
  },
  greetingBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  lastUpdatedText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    fontSize: 12,
  },
  refreshButton: {
    width: 32,
    height: 32,
    borderRadius: adminRadius.xs,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiGrid: {
    marginBottom: adminSpacing.md,
  },
  quickAccessGrid: {
    marginBottom: adminSpacing.md,
  },
  workQueueList: {
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.md,
  },
  approvalInboxList: {
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.md,
  },
  activityCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  fullActionBoxCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    paddingVertical: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    gap: adminSpacing.sm,
    ...adminShadow.sm,
  },
  fullActionIconBox: {
    width: 36,
    height: 36,
    borderRadius: adminRadius.sm,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fullActionText: {
    flex: 1,
    ...adminType.body,
    color: adminColors.ink,
  },
  activityItemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: adminSpacing.sm,
    paddingVertical: adminSpacing.xs,
  },
  activityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: adminColors.brand,
    marginTop: 5,
  },
  activityTextCol: {
    flex: 1,
  },
  activityTitle: {
    color: adminColors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  activityTime: {
    color: adminColors.muted,
    fontSize: 11,
    marginTop: 2,
  },
  bottomBar: {
    flexDirection: 'row',
    backgroundColor: adminColors.card,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    paddingVertical: adminSpacing.xs,
    paddingBottom: adminSpacing.sm,
  },
  bottomTabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  bottomTabLabel: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    fontSize: 10,
    fontWeight: '600',
    marginTop: 2,
  },
  bottomTabLabelActive: {
    color: adminColors.brand,
    fontWeight: '800',
  },
});

export default SuperAdminDashboardScreen;
