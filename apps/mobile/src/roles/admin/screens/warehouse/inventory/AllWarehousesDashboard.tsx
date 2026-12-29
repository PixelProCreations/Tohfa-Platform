// Design id: M3S01 (Main variant)
//
// The stock home of a caller who sees every warehouse and picked none (Super
// Admin, TOHFA Admin). The header is the design's; the sections are the same
// live ones the Main shell draws (MainInventoryDashboard, BR-116), so no figure
// here is a sample and a missing source shows its placeholder or Retry.
import React, { useMemo } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import { t } from '../../../i18n';
import { adminColors, adminSpacing, adminType } from '../../../theme';
import { useWarehouseOptions } from '../shared/useWarehouseOptions';
import { MainInventoryDashboard } from './MainInventoryDashboard';
import type { MainInventoryTarget } from './mainInventoryMappers';
import { WAREHOUSE_LIST_CODE } from './mappers';
import type { InventoryScreenBaseProps } from './types';
import { useMainInventoryOverview } from './useMainInventoryOverview';
import { WarehouseSelector } from './WarehouseSelector';

export interface AllWarehousesDashboardProps extends InventoryScreenBaseProps {
  /** The warehouse picked in the header; undefined = all of them. */
  warehouseId: string | undefined;
  /** The host's transfers module; the transfer entries do nothing without it. */
  onInitiateTransfer?: (() => void) | undefined;
}

function BackArrowIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function Grid4SquaresIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="7" height="9" rx="1.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="14" y="3" width="7" height="5" rx="1.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="14" y="12" width="7" height="9" rx="1.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="3" y="16" width="7" height="5" rx="1.5" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

/** Where each card, row and tile leads (InventoryFlow route ids); the transfers belong to the host. */
const TARGET_ROUTE: Record<Exclude<MainInventoryTarget, 'transferReceiving' | 'createTransfer'>, string> = {
  stockList: 'M3S02',
  allocation: 'M3S07',
  lowStock: 'M3S09',
  verification: 'M3S10',
  varianceReview: 'M3S12',
  // Without an adjustment id this is the PENDING approval queue.
  adjustments: 'M3S17',
  ledger: 'M3S06',
};

export function AllWarehousesDashboard({
  scope,
  can,
  warehouseId,
  onBack,
  onNavigate,
  onSelectWarehouse,
  onInitiateTransfer,
}: AllWarehousesDashboardProps) {
  const list = useWarehouseOptions({ enabled: can(WAREHOUSE_LIST_CODE) });
  const warehouses = useMemo(
    () => list.options.map((option) => ({ warehouseId: option.warehouseId, name: option.warehouseName })),
    [list.options],
  );
  const overview = useMainInventoryOverview({
    can,
    warehouseId,
    warehouses,
    warehousesSource: {
      status: list.isLoading ? 'loading' : list.error ? 'error' : 'ready',
      error: list.error,
      retry: list.refresh,
    },
    enabled: true,
  });

  const open = (target: MainInventoryTarget) => {
    if (target === 'transferReceiving' || target === 'createTransfer') onInitiateTransfer?.();
    else onNavigate?.(TARGET_ROUTE[target]);
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={styles.container}>
        <View style={styles.headerBand}>
          <View style={styles.header}>
            <View style={styles.headerTopRow}>
              <View style={styles.headerTitleGroup}>
                {onBack ? (
                  <TouchableOpacity
                    style={styles.backButton}
                    onPress={onBack}
                    activeOpacity={0.7}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('inventory.dashboard.backA11y')}
                  >
                    <BackArrowIcon size={22} color={adminColors.onBrand} />
                  </TouchableOpacity>
                ) : null}
                <Grid4SquaresIcon size={22} color={adminColors.onBrand} />
                <Text style={styles.mainHeaderTitle}>{t('inventory.dashboard.title')}</Text>
              </View>
            </View>

            <WarehouseSelector
              scope={scope}
              options={list.options}
              selectedId={warehouseId}
              onSelect={(id) => onSelectWarehouse?.(id)}
            />
          </View>
        </View>

        <MainInventoryDashboard
          overview={overview}
          onOpen={open}
          onOpenWarehouse={(id) => onNavigate?.('M3S02', { view: 'warehouse', warehouseId: id })}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.brand,
  },
  container: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBand: {
    backgroundColor: adminColors.brand,
  },
  header: {
    paddingTop: Platform.OS === 'android' ? 14 : 10,
    paddingHorizontal: adminSpacing.lg,
    paddingBottom: adminSpacing.lg,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    padding: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  mainHeaderTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
});
