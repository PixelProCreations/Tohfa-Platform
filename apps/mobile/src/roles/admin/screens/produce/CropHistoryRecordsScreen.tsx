import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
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
  CompareIcon,
  FilterSlidersIcon,
  SearchIcon,
} from './produceIcons';
import { useProduceRecordList } from '../../api/produceHooks';
import type { ProduceRecordSummaryDto } from '../../api/w5ProduceRecords';
import type { Can } from '../../permissions/can';
import { formatAdminDay } from '../../utils/datetime';
import { t } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';

export interface CompareCropCyclesModalProps {
  visible: boolean;
  onClose: () => void;
  onExportDetails?: () => void;
}

export function CompareCropCyclesModal({
  visible,
  onClose,
  onExportDetails: _onExportDetails,
}: CompareCropCyclesModalProps): React.JSX.Element {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalBackdrop}>
        <Pressable style={styles.modalDismissArea} onPress={onClose} />
        <View style={styles.exportModalContent}>
          <Text style={styles.exportModalTitle}>Compare crop cycles</Text>

          {/* Comparison Table Box */}
          <View style={styles.compareTableBox}>
            <View style={styles.compareTableRow}>
              <View style={{ width: 85 }} />
              <Text style={styles.compareColHeader}>Record A</Text>
              <Text style={styles.compareColHeader}>Record B</Text>
            </View>
            <View style={styles.dottedDivider} />

            <View style={styles.compareTableRow}>
              <Text style={styles.compareRowLabel}>Crop</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
            </View>
            <View style={styles.dottedDivider} />

            <View style={styles.compareTableRow}>
              <Text style={styles.compareRowLabel}>Season</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
            </View>
            <View style={styles.dottedDivider} />

            <View style={styles.compareTableRow}>
              <Text style={styles.compareRowLabel}>Zone / plot</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
            </View>
            <View style={styles.dottedDivider} />

            <View style={styles.compareTableRow}>
              <Text style={styles.compareRowLabel}>Quantity</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
              <Text style={styles.compareRowValue}>{ADMIN_NO_VALUE}</Text>
            </View>
          </View>

          <TouchableOpacity style={styles.closeBtn} onPress={onClose} activeOpacity={0.8} accessibilityRole="button">
            <Text style={styles.closeBtnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

export interface HistoryRecordItem {
  id: string;
  title: string;
  badge: string;
  farmerLine: string;
  plotLine: string;
  datesLine: string;
  quantityLine: string;
}

/**
 * One harvested crop record as a history card, from openapi CropRecordSummary
 * only. The record has no human-readable code (its id is a UUID and is never
 * shown), and neither season nor entry source is sent, so those are dashed.
 */
export function toHistoryRecordItem(r: ProduceRecordSummaryDto): HistoryRecordItem {
  const day = (iso: string | null) => (iso === null ? ADMIN_NO_VALUE : formatAdminDay(iso) || ADMIN_NO_VALUE);
  return {
    id: r.id,
    title: t('wiringFarmers.produce.history.title', { crop: r.crop.name, season: ADMIN_NO_VALUE }),
    badge: t(`wiringFarmers.produce.status.${r.status}`),
    farmerLine: t('wiringFarmers.produce.history.farmerLine', {
      record: ADMIN_NO_VALUE,
      code: r.farmer.tohfaFarmerId,
      name: r.farmer.name,
    }),
    plotLine: t('wiringFarmers.produce.history.plotLine', { zone: r.zone?.name ?? ADMIN_NO_VALUE, plot: r.plot.name }),
    datesLine: t('wiringFarmers.produce.history.datesLine', { planted: day(r.plantedOn), harvested: day(r.actualHarvestOn) }),
    quantityLine: t('wiringFarmers.produce.history.quantityLine', {
      quantity: r.actualYieldKg === null ? ADMIN_NO_VALUE : String(r.actualYieldKg),
      source: ADMIN_NO_VALUE,
    }),
  };
}

const HARVESTED_ONLY = ['HARVESTED'] as const;

export interface CropHistoryRecordsScreenProps {
  can: Can;
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  cropId?: string | undefined;
  onBack: () => void;
  onOpenCompareModal?: () => void;
  onSelectCropRecord: (recordId: string, record: ProduceRecordSummaryDto) => void;
  onOpenFilters?: () => void;
  selectedCompareIds?: string[];
  onToggleCompare?: (recordId: string) => void;
}

/**
 * Completed crop cycles: GET /admin/produce/records?status=HARVESTED
 * (produce.calendar.view_consolidated). The counter is the server's
 * `page.total`, never the length of a loaded page.
 */
export function CropHistoryRecordsScreen({
  can,
  farmerId,
  zoneId,
  cropId,
  onBack,
  onOpenCompareModal,
  onSelectCropRecord,
  onOpenFilters,
  selectedCompareIds: controlledCompareIds,
  onToggleCompare: controlledToggleCompare,
}: CropHistoryRecordsScreenProps): React.JSX.Element {
  const [searchTxt, setSearchTxt] = useState('');
  const [localCompareIds, setLocalCompareIds] = useState<string[]>([]);
  const [compareModalVisible, setCompareModalVisible] = useState(false);

  const compareIds = controlledCompareIds ?? localCompareIds;
  const toggleCompare = controlledToggleCompare ?? ((id: string) => {
    setLocalCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  });

  const handleOpenCompare = onOpenCompareModal ?? (() => setCompareModalVisible(true));
  const handleCloseCompare = () => setCompareModalVisible(false);

  const canView = can('produce.calendar.view_consolidated');
  const records = useProduceRecordList({ statuses: HARVESTED_ONLY, q: searchTxt, farmerId, zoneId, cropId }, { enabled: canView });
  const historyRecords: HistoryRecordItem[] = useMemo(() => records.items.map(toHistoryRecordItem), [records.items]);
  const total = records.firstPage?.page.total;

  const renderList = () => {
    if (!canView) return <AdminEmptyState title={t('wiringFarmers.produce.notLoaded')} />;
    if (records.isLoading) return <AdminLoadingState />;
    if (records.error) return <AdminErrorState error={records.error} onRetry={records.refresh} />;
    if (historyRecords.length === 0) return <AdminEmptyState title={t('wiringFarmers.produce.history.empty')} />;
    return historyRecords.map((item) => {
      const isSelected = compareIds.includes(item.id);
      return (
        <View key={item.id} style={styles.historyCard}>
          <View style={styles.historyCardTopRow}>
            <Text style={styles.historyCardTitle}>{item.title}</Text>
            <View style={styles.harvestedBadge}>
              <Text style={styles.harvestedBadgeText}>{item.badge}</Text>
            </View>
          </View>

          <Text style={styles.historyCardMeta}>{item.farmerLine}</Text>
          <Text style={styles.historyCardMeta}>{item.plotLine}</Text>
          <Text style={styles.historyCardMeta}>{item.datesLine}</Text>
          <Text style={styles.historyCardMeta}>{item.quantityLine}</Text>

          <View style={styles.historyCardActionsRow}>
            <TouchableOpacity
              onPress={() => {
                // The card is a view model; hand the parent the source record it was built from.
                const source = records.items.find((r) => r.id === item.id);
                if (source !== undefined) onSelectCropRecord(item.id, source);
              }}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={styles.historyActionLink}>{t('wiringFarmers.produce.history.open')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => toggleCompare(item.id)}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text
                style={[
                  styles.historyActionLink,
                  isSelected && { color: adminColors.brand, fontWeight: '700' },
                ]}
              >
                {isSelected ? t('wiringFarmers.produce.history.selected') : t('wiringFarmers.produce.history.select')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    });
  };

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.headerBanner}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={onBack} activeOpacity={0.7} style={styles.backBtnTouch} accessibilityRole="button">
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('wiringFarmers.produce.history.header')}</Text>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 60 }}>
        {/* Search Bar: sent as the server's `q` (never blank). */}
        <View style={styles.searchBarContainer}>
          <SearchIcon size={18} color={adminColors.muted} />
          <TextInput
            style={styles.searchInput}
            placeholder={t('wiringFarmers.produce.history.search')}
            placeholderTextColor={adminColors.placeholder}
            value={searchTxt}
            onChangeText={setSearchTxt}
          />
          <TouchableOpacity
            style={styles.filterTouchBtn}
            onPress={onOpenFilters}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <FilterSlidersIcon size={20} color={adminColors.brand} />
          </TouchableOpacity>
        </View>

        {/* Compare Button */}
        <TouchableOpacity
          style={styles.comparePillButton}
          onPress={handleOpenCompare}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <CompareIcon size={18} color={adminColors.brandDeep} />
          <Text style={styles.comparePillButtonText}>
            {t('wiringFarmers.produce.history.compare', { count: compareIds.length })}
          </Text>
        </TouchableOpacity>

        {/* Subtitle count: the server total, or the dash. */}
        <Text style={styles.historyCyclesCount}>
          {total === undefined ? ADMIN_NO_VALUE : t('wiringFarmers.produce.history.count', { count: total })}
        </Text>

        {renderList()}
      </ScrollView>

      <CompareCropCyclesModal
        visible={compareModalVisible}
        onClose={handleCloseCompare}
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
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    height: 46,
    marginHorizontal: adminSpacing.md,
    marginTop: adminSpacing.md,
    marginBottom: 12,
    gap: adminSpacing.xs,
  },
  searchInput: {
    flex: 1,
    ...adminType.body,
    fontSize: 13.5,
    lineHeight: 18,
    color: adminColors.ink,
  },
  filterTouchBtn: {
    padding: adminSpacing.xs,
  },
  comparePillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: adminColors.border,
    height: 46,
    marginHorizontal: adminSpacing.md,
    marginBottom: 12,
    gap: 8,
  },
  comparePillButtonText: {
    ...adminType.rowTitle,
    fontSize: 14.5,
    lineHeight: 20,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  historyCyclesCount: {
    ...adminType.body,
    fontSize: 13,
    lineHeight: 18,
    color: adminColors.muted,
    marginHorizontal: adminSpacing.md,
    marginBottom: 12,
  },
  historyCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginHorizontal: adminSpacing.md,
    marginBottom: 12,
    ...adminShadow.sm,
  },
  historyCardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  historyCardTitle: {
    ...adminType.sectionHead,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '800',
    color: adminColors.ink,
    flex: 1,
    paddingRight: adminSpacing.sm,
  },
  harvestedBadge: {
    backgroundColor: adminColors.success.bg,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  harvestedBadgeText: {
    ...adminType.caption,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: adminColors.success.text,
  },
  historyCardMeta: {
    ...adminType.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: adminColors.muted,
    marginBottom: 3,
  },
  historyCardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    gap: 20,
  },
  historyActionLink: {
    ...adminType.rowTitle,
    fontSize: 14,
    lineHeight: 19,
    color: adminColors.brandDeep,
    fontWeight: '700',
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
  compareTableBox: {
    backgroundColor: adminColors.card,
    borderRadius: 14,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
  },
  compareTableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  compareColHeader: {
    ...adminType.rowTitle,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: adminColors.ink,
    flex: 1,
    textAlign: 'center',
  },
  compareRowLabel: {
    ...adminType.body,
    fontSize: 12.5,
    lineHeight: 17,
    color: adminColors.muted,
    width: 88,
  },
  compareRowValue: {
    ...adminType.rowTitle,
    fontSize: 12.5,
    lineHeight: 17,
    color: adminColors.ink,
    flex: 1,
    textAlign: 'center',
  },
  dottedDivider: {
    borderBottomWidth: 1,
    borderColor: adminColors.border,
    borderStyle: 'dashed',
    marginVertical: 2,
  },
  closeBtn: {
    height: 48,
    borderWidth: 1.5,
    borderColor: adminColors.border,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  closeBtnText: {
    ...adminType.rowTitle,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
    color: adminColors.ink,
  },
});
