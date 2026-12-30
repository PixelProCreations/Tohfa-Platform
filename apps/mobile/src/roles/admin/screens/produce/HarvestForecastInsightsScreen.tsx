/**
 * Harvest Forecast & Crop Insights (Produce Control quick action).
 *
 * Two tabs, two different views and data sources (the screen used to draw the
 * same projection card under both tabs):
 *  - Forecast: GET /admin/produce/records filtered to PLANNED,GROWING, listed
 *    by expected harvest date within the chosen window. Expected harvests are
 *    forecasts (BR-142) and are labelled as such.
 *  - Insights: exact per-status record counts (api/produceInsights.ts). There
 *    is no admin crop-insight endpoint (the crop-planning-insight aggregator is
 *    farmer-only), so this shows what the admin API can answer exactly.
 *
 * Gated on produce.calendar.view_consolidated; without it nothing is fetched.
 * Pure decisions live in ./harvestForecastLogic.ts.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { BackArrowIcon, DownloadIcon } from './produceIcons';
import { useProduceRecordCount, useProduceRecordList } from '../../api/produceHooks';
import { useProduceStatusCounts } from '../../api/produceInsights';
import { listProduceRecords } from '../../api/w5ProduceRecords';
import { shareCsvFile } from '../../native/shareCsvFile';
import { todayInIndia } from '../../api/pricingMappers';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { formatAdminDay } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { queryViewState } from '../warehouse/shared/queryViewState';
import {
  FORECAST_STATUSES,
  FORECAST_WINDOWS,
  buildHarvestForecast,
  buildStatusInsights,
  fetchAllProduceRecords,
  PRODUCE_EXPORT_FILE_NAME,
  produceRecordsToCsv,
  type ForecastWindow,
} from './harvestForecastLogic';

export interface ExportCropRecordsModalProps {
  visible: boolean;
  rowCountText?: string;
  onClose: () => void;
  onDownloadCSV: () => void;
  /** True while the records are being fetched and handed to the share sheet. */
  busy?: boolean;
  /** Set when the last download failed; the modal stays open so it can be retried. */
  errorText?: string | null;
}

export function ExportCropRecordsModal({
  visible,
  rowCountText,
  onClose,
  onDownloadCSV,
  busy = false,
  errorText = null,
}: ExportCropRecordsModalProps): React.JSX.Element {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable style={styles.modalDismissArea} onPress={onClose} />
        <View style={styles.exportModalContent}>
          <Text style={styles.exportModalTitle}>{t('produce.export.title')}</Text>

          <View style={styles.exportInfoBox}>
            <View style={styles.tableRow}>
              <Text style={styles.rowLabel}>{t('produce.export.rows')}</Text>
              <Text style={styles.rowValue}>{rowCountText || ADMIN_NO_VALUE}</Text>
            </View>
            <View style={styles.divider} />
            <View style={[styles.tableRow, styles.tableRowTop]}>
              <Text style={styles.rowLabel}>{t('produce.export.columns')}</Text>
              <Text style={[styles.rowValue, styles.columnList]}>{t('produce.export.columnList')}</Text>
            </View>
          </View>

          <Text style={styles.exportFootnote}>{t('produce.export.footnote')}</Text>
          {errorText ? (
            <Text style={styles.exportError} accessibilityRole="alert">
              {errorText}
            </Text>
          ) : null}

          <View style={styles.exportActionsRow}>
            <TouchableOpacity
              style={styles.exportBtnOutline}
              onPress={onDownloadCSV}
              disabled={busy}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy }}
            >
              <Text style={styles.exportBtnOutlineText}>{busy ? t('produce.export.preparing') : t('produce.export.download')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.exportBtnOutline} onPress={onClose} activeOpacity={0.75} accessibilityRole="button">
              <Text style={styles.exportBtnOutlineText}>{t('produce.export.close')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export interface HarvestForecastInsightsScreenProps {
  can: Can;
  onBack: () => void;
  onOpenExportModal?: () => void;
  onOpenFilters?: () => void;
  farmerId?: string | undefined;
  zoneId?: string | undefined;
  cropId?: string | undefined;
}

type Tab = 'forecast' | 'insights';

function kgText(kg: number | null): string {
  return kg === null ? ADMIN_NO_VALUE : t('produce.forecast.kg', { kg: String(Math.round(kg)) });
}

export function HarvestForecastInsightsScreen({
  can,
  onBack,
  onOpenExportModal,
  onOpenFilters: _onOpenFilters,
  farmerId,
  zoneId,
  cropId,
}: HarvestForecastInsightsScreenProps): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<Tab>('forecast');
  const [localExportVisible, setLocalExportVisible] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const canView = can('produce.calendar.view_consolidated');
  const filters = { farmerId, zoneId, cropId };

  const { data: recordCountData } = useProduceRecordCount({}, { enabled: canView });
  const totalRecords = recordCountData?.page?.total;
  const rowCountText =
    totalRecords !== undefined ? t('produce.export.rowCount', { count: String(totalRecords) }) : ADMIN_NO_VALUE;

  // Both sources are fetched only while their tab is showing.
  const forecastList = useProduceRecordList(
    { ...filters, statuses: FORECAST_STATUSES },
    { enabled: canView && activeTab === 'forecast' },
  );
  const statusCounts = useProduceStatusCounts(filters, { enabled: canView && activeTab === 'insights' });

  const handleOpenExport = onOpenExportModal ?? (() => setLocalExportVisible(true));
  const handleCloseExport = () => {
    setLocalExportVisible(false);
    setExportError(null);
  };
  // The file is the whole matching set (every status, every page), not what the Forecast tab shows.
  const handleDownloadCsv = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const records = await fetchAllProduceRecords((cursor) => listProduceRecords(filters, cursor));
      await shareCsvFile(produceRecordsToCsv(records), PRODUCE_EXPORT_FILE_NAME, t('produce.export.chooserTitle'));
      setLocalExportVisible(false);
    } catch {
      setExportError(t('produce.export.failed'));
    } finally {
      setExporting(false);
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'forecast', label: t('produce.forecast.tab.forecast') },
    { id: 'insights', label: t('produce.forecast.tab.insights') },
  ];

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      <View style={styles.headerBanner}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity onPress={onBack} activeOpacity={0.7} style={styles.backBtnTouch} accessibilityRole="button">
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t('produce.forecast.title')}</Text>
        </View>
      </View>

      {!canView ? (
        <AdminEmptyState
          title={t('produce.forecast.denied.title')}
          subtitle={t('produce.forecast.denied.subtitle')}
          iconName="lock"
        />
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          <View style={styles.tabsContainer} accessibilityRole="tablist">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  testID={`harvest-tab-${tab.id}`}
                  style={[styles.tabButton, active && styles.tabButtonActive]}
                  onPress={() => setActiveTab(tab.id)}
                  activeOpacity={0.85}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.tabText, active && styles.tabTextActive]}>{tab.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {activeTab === 'forecast' ? (
            <ForecastPanel list={forecastList} />
          ) : (
            <InsightsPanel counts={statusCounts} />
          )}

          <TouchableOpacity style={styles.exportActionBtn} onPress={handleOpenExport} activeOpacity={0.8} accessibilityRole="button">
            <DownloadIcon size={18} color={adminColors.brand} />
            <Text style={styles.exportActionBtnText}>{t('produce.export.button')}</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      <ExportCropRecordsModal
        visible={localExportVisible}
        rowCountText={rowCountText}
        onClose={handleCloseExport}
        onDownloadCSV={() => void handleDownloadCsv()}
        busy={exporting}
        errorText={exportError}
      />
    </View>
  );
}

type ForecastListState = ReturnType<typeof useProduceRecordList>;

function ForecastPanel({ list }: { list: ForecastListState }): React.JSX.Element {
  const [window, setWindow] = useState<ForecastWindow>('all');
  const forecast = useMemo(() => buildHarvestForecast(list.items, todayInIndia(), window), [list.items, window]);
  const state = queryViewState({ isLoading: list.isLoading, error: list.error, itemCount: list.items.length });

  // The summary totals and the window filter are computed client-side, so they are only right once every
  // page is in. Keep pulling pages until the server says there are no more; a failed page stops the loop
  // (the Load more button below is then the manual retry).
  const { hasMore, isLoading, error, loadMore } = list;
  useEffect(() => {
    if (hasMore && !isLoading && !error) loadMore();
  }, [hasMore, isLoading, error, loadMore, list.items.length]);

  const loadMoreButton = list.hasMore ? (
    <TouchableOpacity style={styles.loadMoreBtn} onPress={list.loadMore} accessibilityRole="button">
      <Text style={styles.loadMoreText}>{t('produce.forecast.loadMore')}</Text>
    </TouchableOpacity>
  ) : null;

  return (
    <View testID="harvest-forecast-panel">
      <View style={styles.windowRow}>
        {FORECAST_WINDOWS.map((w) => {
          const selected = window === w;
          return (
            <TouchableOpacity
              key={w}
              style={[styles.windowBtn, selected && styles.windowBtnActive]}
              onPress={() => setWindow(w)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.windowText, selected && styles.windowTextActive]}>
                {t(`produce.forecast.window.${w}`)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {state === 'loading' ? (
        <AdminLoadingState variant="cards" screenName="harvestForecast" />
      ) : state === 'error' ? (
        <AdminErrorState error={list.error} onRetry={list.refresh} />
      ) : state === 'empty' || forecast.rows.length === 0 ? (
        <>
          <AdminEmptyState
            variant="compact"
            iconName="event_upcoming"
            title={t('produce.forecast.empty.title')}
            subtitle={t('produce.forecast.empty.subtitle')}
          />
          {loadMoreButton}
        </>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>{t('produce.forecast.summary.title')}</Text>
            <View style={styles.tableRow}>
              <Text style={styles.rowLabel}>{t('produce.forecast.summary.expectedVolume')}</Text>
              <Text style={styles.rowValue}>{kgText(forecast.totalExpectedYieldKg)}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.tableRow}>
              <Text style={styles.rowLabel}>{t('produce.forecast.summary.plantings')}</Text>
              <Text style={styles.rowValue}>{String(forecast.rows.length)}</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.tableRow}>
              <Text style={styles.rowLabel}>{t('produce.forecast.summary.cropTypes')}</Text>
              <Text style={styles.rowValue}>{String(forecast.cropTypeCount)}</Text>
            </View>
            <Text style={styles.note}>{t('produce.forecast.note')}</Text>
          </View>

          <Text style={styles.sectionTitle}>{t('produce.forecast.listTitle')}</Text>
          {forecast.rows.map((row) => (
            <View key={row.id} style={styles.forecastRow}>
              <View style={styles.forecastRowMain}>
                <Text style={styles.forecastCrop}>{row.cropName}</Text>
                <Text style={styles.forecastMeta}>
                  {[row.variety, row.farmerName, row.zoneName, row.plotName].filter(Boolean).join(' · ')}
                </Text>
                <Text style={styles.forecastDate}>
                  {t('produce.forecast.expectedOn', { date: formatAdminDay(row.expectedHarvestOn) })}
                </Text>
              </View>
              <Text style={styles.rowValue}>{kgText(row.expectedYieldKg)}</Text>
            </View>
          ))}
          {loadMoreButton}
        </>
      )}
    </View>
  );
}

type StatusCountsState = ReturnType<typeof useProduceStatusCounts>;

const STATUS_BAR_COLOUR = {
  PLANNED: adminColors.platform.info,
  GROWING: adminColors.brand,
  HARVESTED: adminColors.platform.success,
  FAILED: adminColors.platform.error,
} as const;

function InsightsPanel({ counts }: { counts: StatusCountsState }): React.JSX.Element {
  const insights = counts.data ? buildStatusInsights(counts.data) : null;
  const state = queryViewState({
    isLoading: counts.isLoading,
    error: counts.error,
    itemCount: insights?.total ?? 0,
  });

  let body: React.JSX.Element;
  if (state === 'loading') {
    body = <AdminLoadingState variant="cards" screenName="cropInsights" />;
  } else if (state === 'error') {
    body = <AdminErrorState error={counts.error} onRetry={() => void counts.refetch()} />;
  } else if (state === 'empty' || insights === null) {
    body = (
      <AdminEmptyState
        variant="compact"
        iconName="insights"
        title={t('produce.insights.empty.title')}
        subtitle={t('produce.insights.empty.subtitle')}
      />
    );
  } else {
    body = (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{t('produce.insights.title')}</Text>
        <View style={styles.tableRow}>
          <Text style={styles.rowLabel}>{t('produce.insights.total')}</Text>
          <Text style={styles.rowValue}>{String(insights.total)}</Text>
        </View>
        {insights.rows.map((row) => (
          <View key={row.status} style={styles.statusBlock}>
            <View style={styles.tableRow}>
              <Text style={styles.rowLabel}>{t(`produce.insights.status.${row.status}`)}</Text>
              <View style={styles.statusFigures}>
                <Text style={styles.rowValue}>{String(row.count)}</Text>
                <Text style={styles.statusShare}>{t('produce.insights.share', { pct: String(row.sharePct) })}</Text>
              </View>
            </View>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${row.sharePct}%`, backgroundColor: STATUS_BAR_COLOUR[row.status] }]} />
            </View>
          </View>
        ))}
        <Text style={styles.note}>{t('produce.insights.note')}</Text>
      </View>
    );
  }

  return <View testID="crop-insights-panel">{body}</View>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollContent: {
    paddingBottom: adminSpacing.xxxl,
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
    flexShrink: 1,
    color: adminColors.onBrand,
  },
  tabsContainer: {
    flexDirection: 'row',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    marginHorizontal: adminSpacing.md,
    marginVertical: adminSpacing.md,
    padding: adminSpacing.xs,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  tabButton: {
    flex: 1,
    paddingVertical: adminSpacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: adminRadius.sm,
  },
  tabButtonActive: {
    backgroundColor: adminColors.brand,
  },
  tabText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  tabTextActive: {
    color: adminColors.onBrand,
  },
  windowRow: {
    flexDirection: 'row',
    marginHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    gap: adminSpacing.sm,
  },
  windowBtn: {
    flex: 1,
    paddingVertical: adminSpacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
  },
  windowBtnActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  windowText: {
    ...adminType.caption,
    color: adminColors.ink,
    textAlign: 'center',
  },
  windowTextActive: {
    color: adminColors.onBrand,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    ...adminShadow.sm,
  },
  cardTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginBottom: adminSpacing.xs,
  },
  sectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
    marginHorizontal: adminSpacing.md,
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: adminSpacing.sm,
    gap: adminSpacing.sm,
  },
  tableRowTop: {
    alignItems: 'flex-start',
  },
  rowLabel: {
    ...adminType.body,
    color: adminColors.muted,
    flex: 1,
  },
  rowValue: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  columnList: {
    flex: 2,
    textAlign: 'right',
  },
  divider: {
    borderBottomWidth: 1,
    borderColor: adminColors.border,
    borderStyle: 'dashed',
  },
  note: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: adminSpacing.sm,
  },
  forecastRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    marginHorizontal: adminSpacing.md,
    marginBottom: adminSpacing.sm,
  },
  forecastRowMain: {
    flex: 1,
    gap: adminSpacing.xs,
  },
  forecastCrop: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  forecastMeta: {
    ...adminType.rowMeta,
    color: adminColors.muted,
  },
  forecastDate: {
    ...adminType.rowMeta,
    color: adminColors.brand,
  },
  loadMoreBtn: {
    alignItems: 'center',
    paddingVertical: adminSpacing.md,
  },
  loadMoreText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  statusBlock: {
    paddingTop: adminSpacing.xs,
  },
  statusFigures: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: adminSpacing.sm,
  },
  statusShare: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  barTrack: {
    height: adminSpacing.sm,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.platform.neutral100,
    overflow: 'hidden',
  },
  barFill: {
    height: '100%',
    borderRadius: adminRadius.full,
  },
  exportActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.sm,
    paddingVertical: adminSpacing.md,
    marginHorizontal: adminSpacing.md,
    marginTop: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.lg,
    backgroundColor: adminColors.card,
  },
  exportActionBtnText: {
    ...adminType.rowTitle,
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
    borderTopLeftRadius: adminRadius.xl,
    borderTopRightRadius: adminRadius.xl,
    padding: adminSpacing.lg,
    paddingBottom: adminSpacing.xxl,
  },
  exportModalTitle: {
    ...adminType.title,
    color: adminColors.ink,
    marginBottom: adminSpacing.md,
  },
  exportInfoBox: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
  },
  exportFootnote: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.lg,
  },
  exportActionsRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
  },
  exportError: {
    ...adminType.caption,
    color: adminColors.platform.error,
    marginBottom: adminSpacing.md,
  },
  exportBtnOutline: {
    flex: 1,
    paddingVertical: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
  },
  exportBtnOutlineText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
});
