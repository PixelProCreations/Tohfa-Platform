/**
 * Super Admin More Screen
 * Exact UI implementation matching origin/Superadmin-main (Grouped operational navigation).
 * Strictly adheres to Admin Design Tokens from ../../theme.
 * Grouped into:
 *   1. FARM & PRODUCE (Produce & Crops, Audit, Inputs & Pest, Market & Pricing, Purchases, Zone Management)
 *   2. SALES & MONEY (Allocation, Sales & Orders, Customers)
 *   3. PEOPLE (Staff & Admin Accounts, Community)
 *   4. SYSTEM (Notifications, Reports, Settings & Profile, Logout)
 *
 * Gated by docs/rbac.json codes through `can`, never role checks.
 */
import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';

import { AdminConfirmDialog } from '../../components';
import {
  adminColors,
  adminRadius,
} from '../../theme';
import { type Can } from '../../permissions/can';
import { t } from '../../i18n';
import { SwitchArrowsIcon } from '../../components/AdminIcons';
import { switchableDashboards } from './dashboard-switch/dashboardSwitchModel';

export interface SuperAdminMoreScreenProps {
  can?: Can | undefined;
  onBack?: () => void;
  onNavigateProduce?: () => void;
  onNavigateAudit?: () => void;
  onNavigateInputsPest?: () => void;
  onNavigateMarketPricing?: () => void;
  onNavigatePurchases?: () => void;
  onNavigateAllocation?: () => void;
  onNavigateSalesOrders?: () => void;
  onNavigateCustomers?: () => void;
  onNavigateStaff?: () => void;
  /** Staff & Admin Accounts module (admin logins: GET /admin/accounts, role.definition.view). */
  onNavigateAdminAccounts?: () => void;
  onNavigateCommunity?: () => void;
  onNavigateNotifications?: () => void;
  onNavigateReports?: () => void;
  onNavigateSettings?: () => void;
  onNavigateZoneManagement?: () => void;
  onLogout?: (() => void) | undefined;
  /** "Switch dashboard": open another admin dashboard in view-as mode. Drawn only when a dashboard is available. */
  onSwitchDashboard?: (() => void) | undefined;
}

// ─── SVG Icons ────────────────────────────────────────────────────────────────

function BackArrowWhiteIcon({ size = 20, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M19 12H5M12 19l-7-7 7-7" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function ChevronRightIcon({ size = 16, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// 1. Produce & Crops
function SproutPlantIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 21v-7M7 11a5 5 0 015-5 5 5 0 015 5c0 2.5-2 4.5-5 4.5S7 13.5 7 11z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M12 6a3 3 0 00-3-3M12 6a3 3 0 013-3" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

// 2. Audit
function AuditChecklistIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="16" rx="2" stroke={color} strokeWidth="2" />
      <Path d="M8 10l2 2 4-4" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="8" y1="15" x2="16" y2="15" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

// 3. Inputs & Pest
function InputsPestIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 4v4M12 8a4 4 0 014 4v2a4 4 0 01-8 0v-2a4 4 0 014-4z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M7 11H3M21 11h-4M7 15l-3 2M20 17l-3-2M9 5L7 3M15 5l2-2" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// 4. Market & Pricing
function MarketPricingStoreIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 9l2-5h14l2 5M3 9h18v10a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M3 9c0 1.5 1.5 2.5 3 2.5s3-1 3-2.5c0 1.5 1.5 2.5 3 2.5s3-1 3-2.5c0 1.5 1.5 2.5 3 2.5s3-1 3-2.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
      <Path d="M10 16h4v5h-4z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    </Svg>
  );
}

// 5. Purchases
function PurchasesCartIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="9" cy="20" r="1.5" fill={color} />
      <Circle cx="18" cy="20" r="1.5" fill={color} />
      <Path d="M3 4h3l2.5 11h10l2-8H6.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M12 8v4M10 10h4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

// 6. Zone Management
function ZoneManagementIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="9" r="2.5" stroke={color} strokeWidth="1.8" />
    </Svg>
  );
}

// 7. Allocation
function AllocationPieIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M21.21 15.89A10 10 0 118 2.83" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M22 12A10 10 0 0012 2v10z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// 8. Sales & Orders
function SalesRegisterIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="16" rx="2" stroke={color} strokeWidth="2" />
      <Line x1="3" y1="9" x2="21" y2="9" stroke={color} strokeWidth="2" />
      <Path d="M8 14h2M14 14h2M8 17h4" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

// 9. Customers
function CustomersIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M16 21v-2a4 4 0 00-4-4H7a4 4 0 00-4 4v2" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9.5" cy="7.5" r="3.5" stroke={color} strokeWidth="2" />
      <Path d="M20 8v6M23 11h-6" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

// 10. Staff & Admin Accounts
function StaffBadgeIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 2L4 6v6c0 5.25 3.4 10.15 8 11.35 4.6-1.2 8-6.1 8-11.35V6l-8-4z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="12" cy="10" r="2.5" stroke={color} strokeWidth="1.8" />
      <Path d="M8 16c0-1.8 1.8-3 4-3s4 1.2 4 3" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    </Svg>
  );
}

// 11. Community
function CommunityTeamIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="9" cy="7" r="4" stroke={color} strokeWidth="2" />
      <Path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// 12. Notifications
function NotificationsBellIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M13.73 21a2 2 0 01-3.46 0" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// 13. Reports
function ReportsDocumentIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M14 2v6h6M16 13H8M16 17H8M10 9H8" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// 14. Settings
function SystemSettingsGearIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3" stroke={color} strokeWidth="2" />
      <Path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z" stroke={color} strokeWidth="1.8" />
    </Svg>
  );
}

// 15. Logout
function LogoutIcon({ size = 22, color = adminColors.danger.text }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M16 17l5-5-5-5M21 12H9" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

interface MenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  actionKey: string;
  gateCode?: string;
}

interface MoreMenuGroup {
  groupTitle: string;
  items: MenuItem[];
}

export function SuperAdminMoreScreen({
  can,
  onBack,
  onNavigateProduce,
  onNavigateAudit,
  onNavigateInputsPest,
  onNavigateMarketPricing,
  onNavigatePurchases,
  onNavigateAllocation,
  onNavigateSalesOrders,
  onNavigateCustomers,
  onNavigateStaff,
  onNavigateAdminAccounts,
  onNavigateCommunity,
  onNavigateNotifications,
  onNavigateReports,
  onNavigateSettings,
  onNavigateZoneManagement,
  onLogout,
  onSwitchDashboard,
}: SuperAdminMoreScreenProps): React.JSX.Element {
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const allGroups: MoreMenuGroup[] = [
    {
      groupTitle: 'FARM & PRODUCE',
      items: [
        {
          id: 'produce_crops',
          label: 'Crop & Produce Calendar',
          icon: <SproutPlantIcon />,
          actionKey: 'produce',
          gateCode: 'produce.calendar.view_consolidated',
        },
        {
          id: 'audit',
          label: 'Audit Management',
          icon: <AuditChecklistIcon />,
          actionKey: 'audit',
          gateCode: 'audit.view',
        },
        {
          id: 'inputs_pest',
          label: 'Inputs & Pest Management',
          icon: <InputsPestIcon />,
          actionKey: 'inputs',
          gateCode: 'inputs.catalog.manage',
        },
        {
          id: 'market_pricing',
          label: 'Market & Pricing',
          icon: <MarketPricingStoreIcon />,
          actionKey: 'market_pricing',
          gateCode: 'pricing.fair_price.view',
        },
        {
          id: 'purchases',
          label: 'Purchase & Sales Orders',
          icon: <PurchasesCartIcon />,
          actionKey: 'purchases',
          gateCode: 'purchase.order.view',
        },
        {
          id: 'zone_management',
          label: 'Zone Management',
          icon: <ZoneManagementIcon />,
          actionKey: 'zone_management',
          gateCode: 'zone.view',
        },
      ],
    },
    {
      groupTitle: 'SALES & MONEY',
      items: [
        {
          id: 'allocation',
          label: 'Stock Allocation',
          icon: <AllocationPieIcon />,
          actionKey: 'allocation',
          gateCode: 'allocation.dashboard.view',
        },
        {
          id: 'sales_orders',
          label: 'Sales & Orders',
          icon: <SalesRegisterIcon />,
          actionKey: 'sales_orders',
          gateCode: 'order.list.view_all',
        },
        {
          id: 'customers',
          label: 'Customer Management',
          icon: <CustomersIcon />,
          actionKey: 'customers',
          gateCode: 'customer.list.view',
        },
      ],
    },
    {
      groupTitle: 'PEOPLE',
      items: [
        {
          id: 'staff_admin',
          label: 'Staff & Admin Accounts',
          icon: <StaffBadgeIcon />,
          actionKey: 'staff',
          gateCode: 'admin.staff.list_view',
        },
        {
          id: 'admin_accounts',
          label: t('moreMenu.row.admin_accounts'),
          icon: <StaffBadgeIcon />,
          actionKey: 'admin_accounts',
          // GET /admin/accounts is any-of admin.staff.list_view | role.definition.view; every admin role holds the latter.
          gateCode: 'role.definition.view',
        },
        {
          id: 'community_learning',
          label: 'Community & Knowledge',
          icon: <CommunityTeamIcon />,
          actionKey: 'community',
          gateCode: 'farmer.learning.view',
        },
      ],
    },
    {
      groupTitle: 'SYSTEM',
      items: [
        {
          id: 'notifications',
          label: 'Notifications',
          icon: <NotificationsBellIcon />,
          actionKey: 'notifications',
          gateCode: 'notification.own.view',
        },
        {
          id: 'reports',
          label: 'Reports',
          icon: <ReportsDocumentIcon />,
          actionKey: 'reports',
          gateCode: 'report.export.file',
        },
        // The rbac codes of each dashboard decide (switchableDashboards), not a role name.
        ...(onSwitchDashboard !== undefined && switchableDashboards(can).length > 0
          ? [
              {
                id: 'switch_dashboard',
                label: t('dashboardSwitch.menuRow'),
                icon: <SwitchArrowsIcon size={20} color={adminColors.brand} />,
                actionKey: 'switch_dashboard',
              },
            ]
          : []),
        {
          id: 'settings',
          label: 'Settings & Profile',
          icon: <SystemSettingsGearIcon />,
          actionKey: 'settings',
        },
        {
          id: 'logout',
          label: 'Logout',
          icon: <LogoutIcon />,
          actionKey: 'logout',
        },
      ],
    },
  ];

  // RBAC permission filtering: gateCode requires can(gateCode). If can is absent, fail closed for gated items.
  const menuGroups: MoreMenuGroup[] = allGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (!item.gateCode) return true; // Always visible (settings, logout)
        if (!can) return false;
        return can(item.gateCode);
      }),
    }))
    .filter((group) => group.items.length > 0);

  const handleLogout = () => {
    setShowLogoutConfirm(true);
  };

  const handleItemPress = (actionKey: string) => {
    if (actionKey === 'produce' && onNavigateProduce) {
      onNavigateProduce();
    } else if (actionKey === 'audit' && onNavigateAudit) {
      onNavigateAudit();
    } else if (actionKey === 'inputs' && onNavigateInputsPest) {
      onNavigateInputsPest();
    } else if (actionKey === 'market_pricing' && onNavigateMarketPricing) {
      onNavigateMarketPricing();
    } else if (actionKey === 'purchases' && onNavigatePurchases) {
      onNavigatePurchases();
    } else if (actionKey === 'allocation' && onNavigateAllocation) {
      onNavigateAllocation();
    } else if (actionKey === 'sales_orders' && onNavigateSalesOrders) {
      onNavigateSalesOrders();
    } else if (actionKey === 'customers' && onNavigateCustomers) {
      onNavigateCustomers();
    } else if (actionKey === 'staff' && onNavigateStaff) {
      onNavigateStaff();
    } else if (actionKey === 'admin_accounts' && onNavigateAdminAccounts) {
      onNavigateAdminAccounts();
    } else if (actionKey === 'community' && onNavigateCommunity) {
      onNavigateCommunity();
    } else if (actionKey === 'notifications' && onNavigateNotifications) {
      onNavigateNotifications();
    } else if (actionKey === 'reports' && onNavigateReports) {
      onNavigateReports();
    } else if (actionKey === 'settings' && onNavigateSettings) {
      onNavigateSettings();
    } else if (actionKey === 'zone_management' && onNavigateZoneManagement) {
      onNavigateZoneManagement();
    } else if (actionKey === 'switch_dashboard' && onSwitchDashboard) {
      onSwitchDashboard();
    } else if (actionKey === 'logout') {
      handleLogout();
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ─── Header ─── */}
      <View style={styles.header}>
        {onBack ? (
          <TouchableOpacity
            testID="moreMenu.back"
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <BackArrowWhiteIcon />
          </TouchableOpacity>
        ) : null}
        <Text style={styles.headerTitle}>More</Text>
      </View>

      {/* ─── Menu Groups List ─── */}
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {menuGroups.map((group) => (
          <View key={group.groupTitle} style={styles.groupContainer}>
            <Text style={styles.groupHeader}>{group.groupTitle}</Text>
            {group.items.map((item) => (
              <TouchableOpacity
                key={item.id}
                testID={`moreMenu.row.${item.actionKey}`}
                style={styles.menuItemCard}
                onPress={() => handleItemPress(item.actionKey)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={item.label}
              >
                <View style={styles.itemLeft}>
                  <View style={styles.iconContainer}>{item.icon}</View>
                  <Text
                    style={[
                      styles.itemLabel,
                      item.id === 'logout' && { color: adminColors.danger.text },
                    ]}
                  >
                    {item.label}
                  </Text>
                </View>
                <ChevronRightIcon />
              </TouchableOpacity>
            ))}
          </View>
        ))}

        <View style={{ height: 28 }} />
      </ScrollView>

      <AdminConfirmDialog
        visible={showLogoutConfirm}
        title="Logout?"
        message="Are you sure you want to sign out of your Super Admin account?"
        confirmLabel="Logout"
        cancelLabel="Cancel"
        destructive
        icon={<LogoutIcon />}
        onConfirm={() => {
          setShowLogoutConfirm(false);
          onLogout?.();
        }}
        onCancel={() => setShowLogoutConfirm(false)}
      />
    </SafeAreaView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 12,
  },
  backButton: {
    padding: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    color: adminColors.onBrand,
    fontSize: 20,
    fontWeight: '700',
    includeFontPadding: false,
  },
  content: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollPad: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
  },
  groupContainer: {
    marginBottom: 10,
  },
  groupHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: adminColors.brandDeep,
    letterSpacing: 0.6,
    marginBottom: 8,
    marginTop: 6,
    paddingHorizontal: 2,
    includeFontPadding: false,
  },
  menuItemCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  itemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    flex: 1,
  },
  iconContainer: {
    width: 26,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemLabel: {
    color: adminColors.ink,
    fontSize: 14,
    fontWeight: '700',
    includeFontPadding: false,
  },
});
