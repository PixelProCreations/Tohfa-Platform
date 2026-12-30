/**
 * A Super Admin's view-as session: the chosen admin dashboard, under a banner
 * that names it and leads back to the Super Admin dashboard.
 *
 * Each dashboard reads /auth/me itself, so it runs on the signed-in Super
 * Admin's own permissions and token; the server authorizes every request as
 * that Super Admin (dashboardSwitchModel's docblock). Signing out from inside
 * signs the admin out for real.
 */
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { Can } from '../../../permissions/can';
import { t } from '../../../i18n';
import { adminColors, adminSpacing, adminType } from '../../../theme';
import { TohfaAdminDashboardScreen } from '../TohfaAdminDashboardScreen';
import { FarmerAdminDashboardScreen } from '../FarmerAdminDashboardScreen';
import { MainWarehouseAdminDashboardScreen } from '../MainWarehouseAdminDashboardScreen';
import { SubWarehouseAdminDashboardScreen } from '../SubWarehouseAdminDashboardScreen';
import { HardwareBack } from '../../warehouse/BackPage';
import { viewAsBannerTitle, type ViewAsTarget } from './dashboardSwitchModel';

export interface DashboardViewAsHostProps {
  target: ViewAsTarget;
  can: Can;
  onExit: () => void;
  onSignOut: () => void;
}

function renderDashboard(target: ViewAsTarget, can: Can, onExit: () => void, onSignOut: () => void): React.ReactNode {
  switch (target.dashboard) {
    case 'TOHFA':
      return <TohfaAdminDashboardScreen onSignOut={onSignOut} />;
    case 'FARMER_ADMIN':
      return <FarmerAdminDashboardScreen onSignOut={onSignOut} />;
    case 'MAIN_WH':
      return <MainWarehouseAdminDashboardScreen onSignOut={onSignOut} />;
    case 'SUB_WH':
      return (
        <SubWarehouseAdminDashboardScreen
          scope={{ warehouseId: target.warehouse.warehouseId, warehouseName: target.warehouse.warehouseName }}
          can={can}
          onSignOut={onSignOut}
          onBack={onExit}
        />
      );
  }
}

export function DashboardViewAsHost({ target, can, onExit, onSignOut }: DashboardViewAsHostProps): React.JSX.Element {
  const name = t(viewAsBannerTitle(target));
  const label =
    target.dashboard === 'SUB_WH'
      ? t('dashboardSwitch.bannerWarehouse', { name, warehouse: target.warehouse.warehouseName })
      : t('dashboardSwitch.banner', { name });
  return (
    <View style={styles.root}>
      {/* Before the dashboard, so its own pages and tabs get the press first; from its Home, Back is Exit. */}
      <HardwareBack
        onBack={() => {
          onExit();
          return true;
        }}
      />
      <View style={styles.banner} testID="dashboardSwitch.banner">
        <Text style={styles.bannerText} numberOfLines={1}>
          {label}
        </Text>
        <TouchableOpacity
          onPress={onExit}
          accessibilityRole="button"
          accessibilityLabel={t('dashboardSwitch.exitA11y')}
          testID="dashboardSwitch.exit"
        >
          <Text style={styles.exitText}>{t('dashboardSwitch.exit')}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.body}>{renderDashboard(target, can, onExit, onSignOut)}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: adminColors.canvas },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.sm,
    backgroundColor: adminColors.brandDeep,
  },
  bannerText: { ...adminType.rowMeta, flex: 1, color: adminColors.onBrand },
  exitText: { ...adminType.rowTitle, color: adminColors.onBrand },
  body: { flex: 1 },
});
