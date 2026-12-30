/**
 * Tohfa Admin shell: the design's bottom tabs (origin/tofhafarmfin-rbac) and
 * the full-screen flows they open. This file is only the host: it fetches
 * /auth/me once, builds `adminCan` from the user's own permissions, and mounts
 *   Home       -> TohfaHomeScreen
 *   Work Queue -> WorkQueueScreen (screens/work-queue)
 *   Inventory  -> WarehouseOverviewScreen
 *   Finance    -> FinanceManagementFlow (screens/finance) — hub + sub-screen routing
 *   More       -> AdminMoreMenuScreen
 * Navigation state lives in tohfa-shell/tohfaShellRoutes.ts.
 *
 * Every flow gets the real `adminCan` (empty, so deny-all, until /auth/me
 * arrives) and, being opened by an all-warehouses admin, an all-warehouses
 * scope, or the warehouse picked on the overview. Gating is per screen and
 * server-side; nothing here checks a role name.
 *
 * Home callbacks wired: notifications, profile (the admin's own profile),
 * farmers (list + pending), pricing, inventory tab, one warehouse's stock,
 * finance tab, dues & payouts, transfers, cash top-up, receiving, staff (list +
 * create), invoices, produce listings (every status; a listing opens its
 * review), listing approval queue (attention items), purchase orders, audits,
 * produce calendar, HORECA channel orders, sales, work-queue tab, operations
 * overview (its links open their modules on top of it).
 * More menu (grouped like the Super Admin More screen) also opens Community &
 * Knowledge Management and Disputes.
 * Not wired yet (no built destination): support, search filter, home refresh.
 */
import React, { useCallback, useEffect, useMemo, useReducer } from 'react';
import { BackHandler, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { fetchMe, getPrimaryAdminRole, type UserMe } from '../../../farmer/api/auth';
import { makeCan } from '../../permissions/can';
import { useAdminMe } from '../../permissions/useAdminMe';
import { AdminSessionErrorBanner } from './AdminSessionErrorBanner';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { FarmerManagementFlow } from '../farmers/FarmerManagementFlow';
import { canOpenFarmers, type FarmersFlowEntry } from '../farmers/flow/farmersFlowNav';
import { PricingFlow } from '../pricing/PricingFlow';
import { TohfaHomeScreen } from '../tohfa-home/TohfaHomeScreen';
import { WarehouseOverviewScreen } from '../operations';
// FinanceManagementFlow is the Finance tab: hub + all sub-screen routing.
import { FinanceManagementFlow } from '../finance';
import { AdminMoreMenuScreen } from '../more/AdminMoreMenuScreen';
import { TohfaAdminSettingsScreen } from '../settings/TohfaAdminSettingsScreen';
import { NotificationsFlow } from '../warehouse/notifications/NotificationsFlow';
import { InventoryFlow } from '../warehouse/inventory/InventoryFlow';
import { ReceivingFlow } from '../warehouse/receiving-qc/ReceivingFlow';
import { TransfersFlow } from '../warehouse/transfers/TransfersFlow';
import { SalesFlow } from '../warehouse/sales-direct/SalesFlow';
import { FinanceFlow } from '../warehouse/finance-expenses/FinanceFlow';
import { WalletFlow } from '../warehouse/wallet-cashtopup/WalletFlow';
import { ReturnsFlow } from '../warehouse/returns-rma/ReturnsFlow';
import { CustomersFlow } from '../warehouse/customers/CustomersFlow';
import { CustomersManagementFlow } from '../customers-management';
import { StaffFlow } from '../warehouse/staff-attendance/StaffFlow';
import { BillingFlow } from '../warehouse/billing-invoices/BillingFlow';
import { OrdersFlow } from '../warehouse/orders/OrdersFlow';
import { ListingsFlow } from '../listings/ListingsFlow';
import { DisputesFlow } from '../disputes/DisputesFlow';
import { PurchaseSalesOrdersScreen } from '../sales/PurchaseSalesOrdersScreen';
import { ProduceControlFlow } from '../produce';
import { AuditManagementFlow } from '../audits/AuditManagementFlow';
import { InputsPestManagementFlow } from '../inputs';
import { AdminAccountsFlow } from './admin-accounts/AdminAccountsFlow';
import { ApprovalsFlow } from './ApprovalsFlow';
import { MarketControlScreen } from './MarketControlScreen';
import { CommunityKnowledgeFlow } from '../community';
import { AdminZoneManagementScreen } from '../zones';
import { WorkQueueScreen } from '../work-queue/WorkQueueScreen';
import { ProfileFlow } from '../warehouse/profile-settings/ProfileFlow';
import { TohfaOperationsOverviewScreen } from '../tohfa-home/TohfaOperationsOverviewScreen';
import { ProduceListingsScreen } from '../produce-listings';
import type { WarehouseScope } from '../warehouse/finance-expenses/types';
import { TohfaTabBar } from '../tohfa-shell/TohfaTabBar';
import { TohfaReportsFlow } from '../tohfa-shell/TohfaReportsFlow';
import { tohfaShellStyles as styles } from '../tohfa-shell/tohfaShellStyles';
import {
  initialTohfaShellState,
  tohfaShellBack,
  tohfaShellReducer,
  tohfaSwitchRoleTarget,
  type LegacyTohfaAdminTab,
  type TohfaShellTab,
  type TohfaSubFlow,
} from '../tohfa-shell/tohfaShellRoutes';

/**
 * Accepted `initialTab` values: the new tabs plus the old five-tab values,
 * which callers (App.tsx's TohfaAdminDashboard route) still pass. Mapping in
 * initialTohfaShellState: Dashboard -> Home; Farmers -> More + Farmers flow;
 * Reports -> More + reports; Profile -> More + Settings hub; Sales -> Finance +
 * sales-direct Sales flow.
 */
export type TohfaAdminTab = TohfaShellTab | LegacyTohfaAdminTab;

/** SalesFlow restarts its stack when its params change identity: module-level, so stable. */
const HORECA_PARAMS = { channel: 'HORECA' } as const;

export interface TohfaAdminDashboardScreenProps {
  onSignOut?: () => void;
  onNavigate?: (screen: string) => void;
  /** Offered in More only when /auth/me shows more than one role. */
  onSwitchRole?: (role: string) => void;
  /** Tab to open on mount (the All Farmers screen's Profile tab opens 'Profile'). */
  initialTab?: TohfaAdminTab | undefined;
}

export function TohfaAdminDashboardScreen({
  onSignOut,
  onNavigate,
  onSwitchRole,
  initialTab,
}: TohfaAdminDashboardScreenProps) {
  const [route, dispatch] = useReducer(tohfaShellReducer, initialTab, initialTohfaShellState);
  // /auth/me is retried and, if it still fails, said out loud with a Retry (never a silent deny-all).
  const { user, status: meStatus, retry: retryMe } = useAdminMe<UserMe>(fetchMe);

  // The signed-in admin's /auth/me permissions; empty (deny) until they arrive.
  const adminCan = useMemo(() => makeCan(user?.permissions), [user]);

  const allWarehouses = useMemo<WarehouseScope>(
    () => ({ warehouseId: undefined, warehouseName: t('profile.scope.allWarehouses') }),
    [],
  );

  // Sign-out is the host's; the fallback is the old shell's.
  const signOut = useCallback(() => {
    if (onSignOut) onSignOut();
    else onNavigate?.('Welcome');
  }, [onSignOut, onNavigate]);

  const open = useCallback((flow: TohfaSubFlow) => dispatch({ type: 'open', flow }), []);
  // Opened from inside a flow (a listing from the produce listings, a module from the
  // operations overview): its back returns to that flow, not to the tab.
  const push = useCallback((flow: TohfaSubFlow) => dispatch({ type: 'push', flow }), []);
  const closeFlow = useCallback(() => dispatch({ type: 'closeFlow' }), []);
  const selectTab = useCallback((tab: TohfaShellTab) => dispatch({ type: 'selectTab', tab }), []);
  const goHome = useCallback(() => selectTab('Home'), [selectTab]);

  // The Farmers flow needs farmer.profile.view_all at its entry (same gate as the mount below).
  const openFarmers = (entry: FarmersFlowEntry, how: 'open' | 'push' = 'open') => {
    if (!canOpenFarmers(adminCan)) return;
    (how === 'push' ? push : open)({ kind: 'farmers', entry });
  };

  // The account's own admin role from /auth/me, for flows that word or lay out
  // screens per role (profile, community). Data, never a literal; undefined
  // until /auth/me answers, and those flows do not open before then.
  const shellRole = user ? (getPrimaryAdminRole(user.roles) ?? undefined) : undefined;

  // "Switch role" needs a second role on /auth/me AND a host that can switch.
  const switchTarget = user
    ? tohfaSwitchRoleTarget(
        user.roles.map((r) => r.code),
        getPrimaryAdminRole(user.roles),
      )
    : undefined;
  const canSwitchRole = onSwitchRole !== undefined && switchTarget !== undefined;

  // Android back: sub-flow -> its tab; other tab -> Home; Home -> not handled
  // (falls through to App.tsx as before). A flow that keeps its own stack
  // re-registers on each render (useFlowBack), so it sits above this listener
  // and pops its own screens first, falling through here only at its root.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (tohfaShellBack(route) === null) return false;
      dispatch({ type: 'back' });
      return true;
    });
    return () => sub.remove();
  }, [route]);

  const renderFlow = (flow: TohfaSubFlow): React.ReactNode => {
    switch (flow.kind) {
      case 'farmers':
        return canOpenFarmers(adminCan) ? (
          <FarmerManagementFlow
            key={flow.entry}
            can={adminCan}
            role="TOHFA_ADMIN"
            initialTab={flow.entry === 'pendingApplications' ? 'applications' : 'farmers'}
            onBack={closeFlow}
          />
        ) : null;
      case 'pricing':
        return <PricingFlow can={adminCan} onBack={closeFlow} onOpenNotifications={() => open({ kind: 'notifications', from: flow })} />;
      case 'notifications':
        return (
          <NotificationsFlow
            scope={allWarehouses}
            can={adminCan}
            onBack={closeFlow}
          />
        );
      case 'settings':
        return <TohfaAdminSettingsScreen can={adminCan} onBack={closeFlow} onSignOut={signOut} />;
      case 'transfers':
        return <TransfersFlow scope={allWarehouses} can={adminCan} onBack={closeFlow} />;
      case 'wallet':
        return <WalletFlow scope={allWarehouses} can={adminCan} onBack={closeFlow} />;
      case 'receiving':
        return (
          <ReceivingFlow scope={allWarehouses} can={adminCan} receiverName={user?.fullName} onBack={closeFlow} />
        );
      case 'inventory': {
        // The overview hands over a warehouse id (no name); none means the whole network.
        const scope: WarehouseScope = flow.warehouseId === undefined ? allWarehouses : { warehouseId: flow.warehouseId };
        return (
          <InventoryFlow
            key={`${flow.screen}:${flow.warehouseId ?? ''}`}
            scope={scope}
            can={adminCan}
            initialScreen={flow.screen}
            onBack={closeFlow}
            onInitiateTransfer={() => open({ kind: 'transfers' })}
          />
        );
      }
      case 'sales':
        return <SalesFlow scope={allWarehouses} can={adminCan} onBack={closeFlow} />;
      case 'finance':
        return (
          <FinanceFlow key={flow.screen} scope={allWarehouses} can={adminCan} initialScreen={flow.screen} onBack={closeFlow} />
        );
      case 'returns':
        return <ReturnsFlow scope={allWarehouses} can={adminCan} onBack={closeFlow} />;
      case 'customers':
        return <CustomersFlow scope={allWarehouses} can={adminCan} onBack={closeFlow} />;
      case 'customersManagement':
        return <CustomersManagementFlow can={adminCan} onBack={closeFlow} />;
      case 'reports':
        return <TohfaReportsFlow onBack={closeFlow} />;
      case 'staff':
        return <StaffFlow key={flow.screen} scope={allWarehouses} can={adminCan} initialScreen={flow.screen} onBack={closeFlow} />;
      case 'billing':
        return <BillingFlow scope={allWarehouses} can={adminCan} onBack={closeFlow} />;
      case 'orders':
        return (
          <OrdersFlow
            key={flow.orderId ?? 'home'}
            scope={allWarehouses}
            can={adminCan}
            initialScreen={flow.orderId ? 'M5S04' : undefined}
            initialParams={flow.orderId ? { orderId: flow.orderId } : undefined}
            onBack={closeFlow}
          />
        );
      case 'listings':
        // warehouseId undefined: Tohfa Admin sees all warehouses. Approve is
        // drawn disabled without a destination warehouse (agent decision noted;
        // owner to decide the approve destination for all-warehouses admins).
        // With a listingId it opens that one listing's review.
        return <ListingsFlow key={flow.listingId ?? 'queue'} can={adminCan} listingId={flow.listingId} onBack={closeFlow} />;
      case 'produceListings':
        return (
          <ProduceListingsScreen
            can={adminCan}
            onBack={closeFlow}
            onOpenListing={(listingId) => push({ kind: 'listings', listingId })}
          />
        );
      case 'operationsOverview':
        return (
          <TohfaOperationsOverviewScreen
            can={adminCan}
            onBack={closeFlow}
            onOpenFarmers={() => openFarmers('list', 'push')}
            onOpenPendingApplications={() => openFarmers('pendingApplications', 'push')}
            onOpenProduceListings={() => push({ kind: 'produceListings' })}
            onOpenAudits={() => push({ kind: 'audits' })}
            onOpenPurchaseOrders={() => push({ kind: 'purchaseOrders' })}
            onOpenWarehouses={() => selectTab('Inventory')}
          />
        );
      case 'profile':
        return shellRole === undefined ? null : (
          <ProfileFlow
            scope={allWarehouses}
            can={adminCan}
            role={shellRole}
            initialScreen="UserProfile"
            onBack={closeFlow}
            onLogout={signOut}
          />
        );
      case 'horeca':
        return <SalesFlow scope={allWarehouses} can={adminCan} initialScreen="ChannelSales" initialParams={HORECA_PARAMS} onBack={closeFlow} />;
      case 'financeHub':
        return <FinanceManagementFlow key={flow.screen} can={adminCan} initialSubScreen={flow.screen} onBack={closeFlow} />;
      case 'community':
        return <CommunityKnowledgeFlow can={adminCan} role={shellRole} onBack={closeFlow} />;
      case 'purchaseOrders':
        return <PurchaseSalesOrdersScreen can={adminCan} onBack={closeFlow} />;
      case 'produce':
        return <ProduceControlFlow can={adminCan} onBack={closeFlow} />;
      case 'audits':
        return <AuditManagementFlow can={adminCan} onBack={closeFlow} />;
      case 'inputs':
        return <InputsPestManagementFlow can={adminCan} onBack={closeFlow} />;
      case 'adminAccounts':
        return <AdminAccountsFlow can={adminCan} onBack={closeFlow} initialScreen="directory" />;
      case 'activityLog':
        return <AdminAccountsFlow can={adminCan} onBack={closeFlow} initialScreen="activity" />;
      case 'disputes':
        return <DisputesFlow can={adminCan} onBack={closeFlow} onOpenNotifications={() => open({ kind: 'notifications', from: flow })} />;
      case 'zones':
        return <AdminZoneManagementScreen can={adminCan} onBack={closeFlow} />;
      case 'market':
        return <MarketControlScreen can={adminCan} onBack={closeFlow} />;
      case 'approvals':
        return <ApprovalsFlow can={adminCan} onBack={closeFlow} />;
      default:
        return null;
    }
  };

  const renderTab = (tab: TohfaShellTab): React.ReactNode => {
    switch (tab) {
      case 'WorkQueue':
        return (
          <WorkQueueScreen
            can={adminCan}
            onBack={goHome}
            onOpenOrders={(orderId) => open(orderId ? { kind: 'orders', orderId } : { kind: 'orders' })}
            onOpenReceiving={() => open({ kind: 'receiving' })}
            onOpenReturns={() => open({ kind: 'returns' })}
          />
        );
      case 'Inventory':
        return (
          <WarehouseOverviewScreen
            can={adminCan}
            onBack={goHome}
            onOpenStockLedger={(warehouseId) => open({ kind: 'inventory', screen: 'M3S02', warehouseId })}
            onOpenStockVerification={(warehouseId) => open({ kind: 'inventory', screen: 'M3S10', warehouseId })}
            onOpenTransfers={() => open({ kind: 'transfers' })}
            onOpenWarehouse={(warehouseId) => open({ kind: 'inventory', screen: 'M3S02', warehouseId })}
            onOpenNotifications={() => open({ kind: 'notifications' })}
          />
        );
      case 'Finance':
        // FinanceManagementFlow handles all sub-screen navigation internally.
        // The shell-level sub-flows (kind: 'finance', 'sales', 'wallet', etc.)
        // remain for external entry points (e.g. initialTohfaShellState('Sales')).
        return <FinanceManagementFlow can={adminCan} onBack={goHome} />;
      case 'More':
        return (
          <AdminMoreMenuScreen
            grouped
            can={adminCan}
            onBack={goHome}
            canSwitchRole={canSwitchRole}
            onLogout={signOut}
            handlers={{
              farmers: () => openFarmers('list'),
              purchase_sales: () => open({ kind: 'purchaseOrders' }),
              produce: () => open({ kind: 'produce' }),
              audit: () => open({ kind: 'audits' }),
              inputs: () => open({ kind: 'inputs' }),
              pricing: () => open({ kind: 'pricing' }),
              customers: () => open({ kind: 'customersManagement' }),
              allocation: () => open({ kind: 'inventory', screen: 'M3S07' }),
              sales_orders: () => open({ kind: 'orders' }),
              staff: () => open({ kind: 'staff', screen: 'Staff' }),
              admin_accounts: () => open({ kind: 'adminAccounts' }),
              disputes: () => open({ kind: 'disputes' }),
              community: () => open({ kind: 'community' }),
              zones: () => open({ kind: 'zones' }),
              market: () => open({ kind: 'market' }),
              approvals: () => open({ kind: 'approvals' }),
              reports: () => open({ kind: 'reports' }),
              notifications: () => open({ kind: 'notifications' }),
              settings: () => open({ kind: 'settings' }),
              ...(canSwitchRole && switchTarget !== undefined
                ? { switch_role: () => onSwitchRole?.(switchTarget) }
                : {}),
            }}
          />
        );
      default:
        return (
          <TohfaHomeScreen
            can={adminCan}
            user={user}
            onOpenNotifications={() => open({ kind: 'notifications' })}
            onOpenProfile={() => open({ kind: 'profile' })}
            onOpenActivityLog={() => open({ kind: 'activityLog' })}
            onOpenPendingApplications={() => openFarmers('pendingApplications')}
            onOpenFarmers={() => openFarmers('list')}
            onOpenPricing={() => open({ kind: 'pricing' })}
            onOpenInventory={() => selectTab('Inventory')}
            onOpenWarehouse={(warehouseId) => open({ kind: 'inventory', screen: 'M3S02', warehouseId })}
            onOpenFinance={() => selectTab('Finance')}
            onOpenTransfers={() => open({ kind: 'transfers' })}
            onOpenCashTopUp={() => open({ kind: 'wallet' })}
            onOpenReceiving={() => open({ kind: 'receiving' })}
            onOpenStaff={() => open({ kind: 'staff', screen: 'Staff' })}
            onCreateStaff={() => open({ kind: 'staff', screen: 'EditStaffProfile' })}
            onOpenInvoices={() => open({ kind: 'billing' })}
            onOpenListingApproval={() => open({ kind: 'listings' })}
            onOpenProduceListings={() => open({ kind: 'produceListings' })}
            onOpenPurchaseOrders={() => open({ kind: 'purchaseOrders' })}
            onOpenWorkQueue={() => selectTab('WorkQueue')}
            onOpenOperationsOverview={() => open({ kind: 'operationsOverview' })}
            onOpenAudits={() => open({ kind: 'audits' })}
            onOpenProduceCalendar={() => open({ kind: 'produce' })}
            onOpenPayouts={() => open({ kind: 'financeHub', screen: 'duesPayouts' })}
            onCreateChannelOrder={() => open({ kind: 'horeca' })}
            onOpenSalesFinanceOverview={() => open({ kind: 'sales' })}
            onRefresh={() => {}}
          />
        );
    }
  };

  // A flow that cannot render yet (Farmers before /auth/me grants view_all)
  // leaves its tab on screen with the bar, never a blank page.
  const flowNode = route.flow === null ? null : renderFlow(route.flow);

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={adminColors.canvas} />
      {meStatus === 'error' ? <AdminSessionErrorBanner onRetry={retryMe} /> : null}
      {flowNode !== null ? (
        <View style={styles.body}>{flowNode}</View>
      ) : (
        <>
          <View style={styles.body}>{renderTab(route.tab)}</View>
          <TohfaTabBar activeTab={route.tab} onSelect={selectTab} />
        </>
      )}
    </SafeAreaView>
  );
}
