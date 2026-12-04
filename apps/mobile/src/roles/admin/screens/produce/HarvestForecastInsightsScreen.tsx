import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import {
  BackArrowIcon,
  DownloadIcon,
} from './produceIcons';
import { useProduceRecordCount, useProduceRecordList } from '../../api/produceHooks';
import { todayInIndia } from '../../api/pricingMappers';
import { countText } from './produceLogic';
import { ADMIN_NO_VALUE } from '../../utils/noValue';

export interface ExportCropRecordsModalProps {
  visible: boolean;
  rowCountText?: string;
  onClose: () => void;
  onDownloadCSV: () => void;
}

export function ExportCropRecordsModal({
  visible,
  rowCountText,
  onClose,
  onDownloadCSV,
}: ExportCropRecordsModalProps): React.JSX.Element {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable style={styles.modalDismissArea} onPress={onClose} />
        <View style={styles.exportModalContent}>
          <Text style={styles.exportModalTitle}>Export crop records</Text>

          <View style={styles.exportInfoBox}>
            <View style={styles.trendTableRow}>
              <Text style={styles.exportInfoLabel}>Rows</Text>
              <Text style={styles.exportInfoValue}>{rowCountText || ADMIN_NO_VALUE}</Text>
            </View>
            <View style={styles.dottedDivider} />
            <View style={[styles.trendTableRow, { alignItems: 'flex-start', paddingTop: 8 }]}>
              <Text style={[styles.exportInfoLabel, { width: 70 }]}>Columns</Text>
              <Text style={[styles.exportInfoValue, { flex: 1, textAlign: 'right', lineHeight: 20 }]}>
                record, farmer ID, zone, plot, crop, variety, season, planting date, stage, expected harvest, status, recorded quantity
              </Text>
            </View>
          </View>

          <Text style={styles.exportFootnote}>
            Expected harvest dates are exported as forecasts. Farmer phone numbers are not included.
          </Text>

          <View style={styles.exportActionsRow}>
            <TouchableOpacity
              style={styles.exportBtnOutline}
              onPress={onDownloadCSV}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <Text style={styles.exportBtnOutlineText}>Download CSV</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.exportBtnOutline}
              onPress={onClose}
              activeOpacity={0.75}
              accessibilityRole="button"
            >
              <Text style={styles.exportBtnOutlineText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export interface HarvestForecastInsightsScreenProps {
  onBack: () => void;
  onOpenExportModal?: () => void;
  onOpenFilters?: () => void;
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  cropId?: string | undefined;
}

export function HarvestForecastInsightsScreen({
  onBack,
  onOpenExportModal,
  onOpenFilters: _onOpenFilters,
  farmerId,
  zoneId,
  cropId,
}: HarvestForecastInsightsScreenProps): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<'forecast' | 'insights'>('forecast');
  const [timeFilter, setTimeFilter] = useState('All');
  const [localExportVisible, setLocalExportVisible] = useState(false);

  const { data: recordCountData } = useProduceRecordCount({});
  const totalRecords = recordCountData?.page?.total;
  const rowCountText = totalRecords !== undefined ? `${totalRecords} crop records` : ADMIN_NO_VALUE;

  const records = useProduceRecordList({ farmerId, zoneId, cropId });

  const projections = useMemo(() => {
    const items = records.items;
    if (items.length === 0) return null;
    const todayIso = todayInIndia();
    let cutoff: string | null = null;
    if (timeFilter === 'Next 30 days' || timeFilter === 'Next 60 days' || timeFilter === 'Next 90 days') {
      const days = timeFilter === 'Next 30 days' ? 30 : timeFilter === 'Next 60 days' ? 60 : 90;
      const d = new Date(todayIso + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + days);
      cutoff = d.toISOString().slice(0, 10);
    }
    const inRange = items.filter((r) => {
      if (r.expectedHarvestOn === null) return false;
      if (r.expectedHarvestOn < todayIso) return false;
      if (cutoff !== null && r.expectedHarvestOn > cutoff) return false;
      return true;
    });
    const totalYield = inRange.reduce((sum, r) => sum + (r.expectedYieldKg ?? 0), 0);
    const activeCropIds = new Set(items.filter((r) => r.status === 'GROWING').map((r) => r.crop.id));
    return {
      expectedVolume: totalYield > 0 ? `${Math.round(totalYield)} kg` : ADMIN_NO_VALUE,
      activeCropTypes: activeCropIds.size,
    };
  }, [records.items, timeFilter]);

  const handleOpenExport = onOpenExportModal ?? (() => setLocalExportVisible(true));
  const handleCloseExport = () => setLocalExportVisible(false);

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.headerBanner}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={onBack} activeOpacity={0.7} style={styles.backBtnTouch} accessibilityRole="button">
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Harvest Forecast & Insights</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        {/* Top Pill Tabs */}
        <View style={styles.forecastTabsContainer}>
          <TouchableOpacity
            style={[
              styles.forecastTabButton,
              activeTab === 'forecast' && styles.forecastTabButtonActive,
            ]}
            onPress={() => setActiveTab('forecast')}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.forecastTabText,
                activeTab === 'forecast' && styles.forecastTabTextActive,
              ]}
            >
              Forecast
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.forecastTabButton,
              activeTab === 'insights' && styles.forecastTabButtonActive,
            ]}
            onPress={() => setActiveTab('insights')}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text
              style={[
                styles.forecastTabText,
                activeTab === 'insights' && styles.forecastTabTextActive,
              ]}
            >
              Insights
            </Text>
          </TouchableOpacity>
        </View>

        {/* Time Filter Pills */}
        <View style={styles.timeFilterRow}>
          {['Next 30 days', 'Next 60 days', 'Next 90 days', 'All'].map((item) => {
            const isSelected = timeFilter === item;
            return (
              <TouchableOpacity
                key={item}
                style={[styles.timeFilterBtn, isSelected && styles.timeFilterBtnActive]}
                onPress={() => setTimeFilter(item)}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <Text style={[styles.timeFilterText, isSelected && styles.timeFilterTextActive]}>
                  {item}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Forecast Card */}
        <View style={styles.forecastCard}>
          <Text style={styles.forecastCardTitle}>Harvest Projection</Text>
          <View style={styles.trendTableRow}>
            <Text style={styles.trendRowLabel}>Expected volume</Text>
            <Text style={styles.trendRowValue}>{projections?.expectedVolume ?? ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.dottedDivider} />
          <View style={styles.trendTableRow}>
            <Text style={styles.trendRowLabel}>Active crop types</Text>
            <Text style={styles.trendRowValue}>{countText(projections?.activeCropTypes ?? null)}</Text>
          </View>
          <View style={styles.dottedDivider} />
          <View style={styles.trendTableRow}>
            <Text style={styles.trendRowLabel}>Forecast accuracy confidence</Text>
            <Text style={styles.trendRowValue}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* Export Button */}
        <TouchableOpacity
          style={styles.exportActionBtn}
          onPress={handleOpenExport}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <DownloadIcon size={18} color={adminColors.brand} />
          <Text style={styles.exportActionBtnText}>Export crop records</Text>
        </TouchableOpacity>
      </ScrollView>

      <ExportCropRecordsModal
        visible={localExportVisible}
        rowCountText={rowCountText}
        onClose={handleCloseExport}
        onDownloadCSV={handleCloseExport}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  backBtnTouch: {
    paddingRight: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
  },
  headerTitle: {
    ...adminType.title,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.3,
    color: adminColors.onBrand,
  },
  forecastTabsContainer: {
    flexDirection: 'row',
    backgroundColor: adminColors.card,
    borderRadius: 14,
    marginHorizontal: adminSpacing.md,
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.md,
    padding: 4,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  forecastTabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  forecastTabButtonActive: {
    backgroundColor: adminColors.brand,
  },
  forecastTabText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    color: adminColors.ink,
    fontWeight: '700',
  },
  forecastTabTextActive: {
    color: adminColors.onBrand,
  },
  timeFilterRow: {
    flexDirection: 'row',
    marginHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    gap: 8,
  },
  timeFilterBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
  },
  timeFilterBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  timeFilterText: {
    ...adminType.rowTitle,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '700',
    color: adminColors.ink,
  },
  timeFilterTextActive: {
    color: adminColors.onBrand,
  },
  forecastCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    ...adminShadow.sm,
  },
  forecastCardTitle: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.ink,
    marginBottom: 6,
  },
  trendTableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  trendRowLabel: {
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: adminColors.muted,
    flex: 1,
  },
  trendRowValue: {
    ...adminType.rowTitle,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
    color: adminColors.ink,
  },
  dottedDivider: {
    borderBottomWidth: 1,
    borderColor: adminColors.border,
    borderStyle: 'dashed',
    marginVertical: 2,
  },
  exportActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 50,
    marginHorizontal: adminSpacing.md,
    marginTop: adminSpacing.md,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    borderRadius: 14,
    backgroundColor: adminColors.card,
  },
  exportActionBtnText: {
    ...adminType.rowTitle,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    color: adminColors.brand,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: adminOverlay.scrim,
    justifyContent: 'flex-end',
  },
  modalDismissArea: {
    flex: 1,
  },
  exportModalContent: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: adminSpacing.lg,
    paddingBottom: 36,
  },
  exportModalTitle: {
    ...adminType.title,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '800',
    color: adminColors.ink,
    marginBottom: adminSpacing.md,
  },
  exportInfoBox: {
    backgroundColor: adminColors.card,
    borderRadius: 14,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  exportInfoLabel: {
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '600',
    color: adminColors.muted,
  },
  exportInfoValue: {
    ...adminType.rowTitle,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '800',
    color: adminColors.ink,
  },
  exportFootnote: {
    ...adminType.body,
    fontSize: 12.5,
    color: adminColors.muted,
    lineHeight: 18,
    marginTop: 14,
    marginBottom: 20,
  },
  exportActionsRow: {
    flexDirection: 'row',
    gap: 12,
  },
  exportBtnOutline: {
    flex: 1,
    height: 48,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  exportBtnOutlineText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
  },
});
