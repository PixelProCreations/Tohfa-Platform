/**
 * Super Admin > More > "Switch dashboard": the admin dashboards this admin may
 * open in view-as mode (dashboardSwitchModel decides which, from rbac codes).
 * The Sub Warehouse dashboard runs inside one warehouse, so it first lists the
 * active sub warehouses (GET /warehouses, warehouse.all.view).
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import type { Can } from '../../../permissions/can';
import { t } from '../../../i18n';
import { adminColors, adminRadius, adminSpacing, adminType } from '../../../theme';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../../warehouse/shared/AsyncStates';
import { useWarehouseOptions } from '../../warehouse/shared/useWarehouseOptions';
import { subWarehouseChoices, switchableDashboards, type DashboardOption, type ViewAsTarget } from './dashboardSwitchModel';

export interface DashboardSwitcherScreenProps {
  can: Can;
  onBack: () => void;
  onSelect: (target: ViewAsTarget) => void;
}

function Row({ title, subtitle, onPress, testID }: { title: string; subtitle?: string; onPress: () => void; testID: string }) {
  return (
    <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.75} accessibilityRole="button" testID={testID}>
      <Text style={styles.rowTitle}>{title}</Text>
      {subtitle === undefined ? null : <Text style={styles.rowSubtitle}>{subtitle}</Text>}
    </TouchableOpacity>
  );
}

function SubWarehousePicker({ onSelect }: { onSelect: (target: ViewAsTarget) => void }) {
  const warehouses = useWarehouseOptions({ activeOnly: true });
  const choices = subWarehouseChoices(warehouses.options);
  if (warehouses.isLoading) return <AdminLoadingState />;
  if (warehouses.error) return <AdminErrorState error={warehouses.error} onRetry={warehouses.refresh} />;
  if (choices.length === 0) return <AdminEmptyState title={t('dashboardSwitch.noWarehouses')} />;
  return (
    <View>
      <Text style={styles.sectionTitle}>{t('dashboardSwitch.pickWarehouse')}</Text>
      {choices.map((w) => (
        <Row
          key={w.warehouseId}
          title={w.warehouseName}
          subtitle={w.warehouseCode}
          testID={`dashboardSwitch.warehouse.${w.warehouseId}`}
          onPress={() => onSelect({ dashboard: 'SUB_WH', warehouse: { warehouseId: w.warehouseId, warehouseName: w.warehouseName } })}
        />
      ))}
    </View>
  );
}

export function DashboardSwitcherScreen({ can, onBack, onSelect }: DashboardSwitcherScreenProps): React.JSX.Element {
  const options = switchableDashboards(can);
  const [pickingWarehouse, setPickingWarehouse] = useState(false);

  const choose = (option: DashboardOption) => {
    if (option.id === 'SUB_WH') setPickingWarehouse(true);
    else onSelect({ dashboard: option.id });
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.header}>
        <TouchableOpacity
          onPress={pickingWarehouse ? () => setPickingWarehouse(false) : onBack}
          accessibilityRole="button"
          accessibilityLabel={t('dashboardSwitch.back')}
          testID="dashboardSwitch.back"
        >
          <Text style={styles.headerBack}>{t('dashboardSwitch.back')}</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {t('dashboardSwitch.title')}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.intro}>{t('dashboardSwitch.intro')}</Text>
        {pickingWarehouse ? (
          <SubWarehousePicker onSelect={onSelect} />
        ) : options.length === 0 ? (
          <AdminEmptyState title={t('dashboardSwitch.noneAvailable')} />
        ) : (
          options.map((option) => (
            <Row
              key={option.id}
              title={t(option.title)}
              subtitle={t(option.subtitle)}
              testID={`dashboardSwitch.option.${option.id}`}
              onPress={() => choose(option)}
            />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: adminColors.canvas },
  header: {
    backgroundColor: adminColors.brand,
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
  },
  headerBack: { ...adminType.body, color: adminColors.onBrand },
  headerTitle: { ...adminType.title, flex: 1, color: adminColors.onBrand },
  content: { padding: adminSpacing.md, gap: adminSpacing.sm },
  intro: { ...adminType.rowMeta, color: adminColors.muted, marginBottom: adminSpacing.sm },
  sectionTitle: { ...adminType.sectionHead, color: adminColors.ink, marginBottom: adminSpacing.sm },
  row: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  rowTitle: { ...adminType.rowTitle, color: adminColors.ink },
  rowSubtitle: { ...adminType.rowMeta, color: adminColors.muted, marginTop: adminSpacing.xs },
});
