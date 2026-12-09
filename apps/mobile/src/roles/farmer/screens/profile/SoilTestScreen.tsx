function ChevronLeft({ size = 20, color = P.primary }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Polyline, Circle, Path } from 'react-native-svg';
import { DocumentViewer, ErrorState, Icon, ModalSafeArea, SafeAreaView, showDialog } from '@tohfa/mobile-ui';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, MIN_TOUCH_TARGET, radius, spacing, typography } from '../../theme';
import { getFarms, getPlots } from '../../api/farms';
import {
  listSoilTests,
  getSoilHealthSummary,
  type SoilTestRecord,
  type SoilHealthSummary,
  type SoilHealthMetric,
} from '../../api/soil';
import { hasLabReport, reportPreviewFailureKey, resolveSoilReport } from './soilReportPreview';

export interface SoilTestScreenProps {
  farmId?: string | undefined;
  /**
   * The test to show, when opened by tapping a row in Soil Test Records.
   * Absent (Profile > Soil Test) means "the latest test".
   */
  recordId?: string | undefined;
  onNavigateBack: () => void;
  /**
   * Receives the farm this screen resolved. From Profile there is no farmId
   * prop -- the screen picks the farmer's farm itself -- so the caller cannot
   * know it; without this the upload screen opened with no farm at all.
   */
  onNavigateToNewSoilTest?: ((farmId: string) => void) | undefined;
}

/**
 * The farm this screen shows: the one it was opened for, else the farmer's first
 * farm -- the same farms[0] Profile's soil card reads its latest test from. Null
 * for a farmer with no farm, so nothing is queried against an empty id.
 */
export async function resolveSoilTestFarmId(
  farmId: string | undefined,
  fetchFarms: () => Promise<{ id: string }[]>,
): Promise<string | null> {
  if (farmId) return farmId;
  const farms = await fetchFarms();
  return farms[0]?.id ?? null;
}

/**
 * Shown wherever a reading is missing. Same convention as
 * SoilHealthTrackerScreen's EMPTY_READING: an honest dash, never a plausible
 * sample number -- a farmer acting on a made-up pH is worse off than one who
 * sees that no test has been recorded.
 */
const EMPTY_VALUE = '—';
const DATE_FORMAT: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' };
const MS_PER_DAY = 1000 * 60 * 60 * 24;
/** How many of the most recent tests feed the fallback trend line. */
const TREND_TEST_COUNT = 5;

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-GB', DATE_FORMAT);
}

function formatValue(value: number | null | undefined): string {
  return value != null ? String(value) : EMPTY_VALUE;
}

/**
 * A trend series built only from real data: the server's chart points when it
 * has at least two, otherwise the farmer's own recorded tests (oldest first).
 * Fewer than two real points means there is no trend to draw -- return [] and
 * let the card show its empty state rather than padding with sample values.
 */
function buildTrendSeries(
  metric: SoilHealthMetric | undefined,
  testValuesNewestFirst: (number | null | undefined)[],
): number[] {
  if (metric && metric.chartPoints.length >= 2) {
    return metric.chartPoints.map((p) => p.value);
  }
  const real = testValuesNewestFirst
    .slice(0, TREND_TEST_COUNT)
    .filter((v): v is number => v != null)
    .reverse();
  return real.length >= 2 ? real : [];
}

/** Trend wording only when the server actually reported a direction. */
function trendLabel(direction: SoilHealthMetric['trendDirection'] | undefined): string {
  if (direction === 'declining') return t('farmer.profile.soil.trendDeclining');
  if (direction === 'improving') return t('farmer.profile.soil.trendImproving');
  if (direction === 'flat') return t('farmer.profile.soil.trendFlat');
  return '';
}

function nextDueText(nextDueDate: string): string | null {
  const due = new Date(nextDueDate).getTime();
  if (Number.isNaN(due)) return null;
  const days = Math.ceil((due - Date.now()) / MS_PER_DAY);
  const date = formatDate(nextDueDate);
  return days >= 0
    ? t('farmer.profile.soil.nextDueAway', { date, days })
    : t('farmer.profile.soil.nextDueOverdue', { date, days: Math.abs(days) });
}

export function SoilTestScreen({
  farmId,
  recordId,
  onNavigateBack,
  onNavigateToNewSoilTest,
}: SoilTestScreenProps): React.JSX.Element {
  const [tests, setTests] = useState<SoilTestRecord[]>([]);
  const [healthSummary, setHealthSummary] = useState<SoilHealthSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [resolvedFarmId, setResolvedFarmId] = useState<string | null>(farmId || null);
  /** Bumped by Retry to re-run the load effect. */
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    void (async () => {
      try {
        const activeFarmId = await resolveSoilTestFarmId(farmId, getFarms);
        if (cancelled) return;
        setResolvedFarmId(activeFarmId);
        if (!activeFarmId) return;

        const plots = await getPlots(activeFarmId);
        if (cancelled) return;

        if (plots.length > 0) {
          // No per-plot catch: a failed fetch must reach the error state below,
          // not render as "no tests recorded" (a farmer would re-test for nothing).
          const perPlot = await Promise.all(plots.map((p) => listSoilTests(activeFarmId, p.id)));
          const all = perPlot.flat().sort((a, b) => (a.testDate < b.testDate ? 1 : -1));
          if (!cancelled) setTests(all);

          const firstPlot = plots[0];
          if (firstPlot) {
            // Tolerated: the summary only enriches the trend cards, which fall
            // back to the real tests above (buildTrendSeries). Its failure cannot
            // make the screen claim there is no data that exists.
            const sum = await getSoilHealthSummary(activeFarmId, firstPlot.id).catch(() => null);
            if (!cancelled && sum) setHealthSummary(sum);
          }
        }
      } catch {
        // Surface the failure instead of rendering it as "no tests recorded".
        if (!cancelled) setLoadError(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [farmId, reloadKey]);

  // BR-260: the test whose lab report's signed URL is being fetched (its Preview
  // button shows a spinner; every Preview is disabled meanwhile), and the URL
  // being shown. The request is aborted if the screen goes away.
  const [openingReportId, setOpeningReportId] = useState<string | null>(null);
  const [reportPreview, setReportPreview] = useState<{ url: string; title: string } | null>(null);
  const reportRequest = useRef<AbortController | null>(null);
  useEffect(() => () => reportRequest.current?.abort(), []);

  const handlePreviewReport = async (test: SoilTestRecord): Promise<void> => {
    if (openingReportId !== null) return;
    // The stored upload id is private; the server signs a short-lived URL on
    // every tap, so an expired one is never reused. Neither is logged or shown.
    const controller = new AbortController();
    reportRequest.current = controller;
    setOpeningReportId(test.id);
    const outcome = await resolveSoilReport(test, resolvedFarmId ?? '', undefined, controller.signal);
    if (controller.signal.aborted) return;
    setOpeningReportId(null);

    switch (outcome.kind) {
      case 'open':
        setReportPreview({
          url: outcome.url,
          title: t('farmer.profile.soil.reportPreview.title', { date: formatDate(test.testDate) }),
        });
        return;
      case 'noDocument':
        showDialog({
          title: t('farmer.profile.soil.reportPreview.noDocument.title'),
          message: t('farmer.profile.soil.reportPreview.noDocument.body'),
          tone: 'info',
        });
        return;
      case 'failed':
        showDialog({
          title: t('farmer.profile.soil.reportPreview.failedTitle'),
          message: t(reportPreviewFailureKey(outcome.error)),
          tone: 'error',
        });
        return;
      case 'cancelled':
        return;
    }
  };

  return (
    <>
      <SoilTestScreenView
        tests={tests}
        healthSummary={healthSummary}
        loading={loading}
        loadError={loadError}
        farmId={resolvedFarmId ?? ''}
        recordId={recordId}
        onRetry={() => setReloadKey((k) => k + 1)}
        onNavigateBack={onNavigateBack}
        onNavigateToNewSoilTest={onNavigateToNewSoilTest}
        openingReportId={openingReportId}
        onPreviewReport={(test) => void handlePreviewReport(test)}
      />
      {reportPreview !== null ? (
        <Modal visible animationType="slide" onRequestClose={() => setReportPreview(null)}>
          <ModalSafeArea style={styles.previewModal}>
            {/*
              The same viewer as a certificate's "View": an image renders in-app, a
              PDF (or unknown type) goes to the phone's reader. If the URL expires
              while open, the viewer shows its retry/error state; closing and
              tapping Preview again fetches a fresh one.
            */}
            <DocumentViewer
              url={reportPreview.url}
              labels={{
                title: reportPreview.title,
                close: t('farmer.common.close'),
                externalBody: t('farmer.documentViewer.externalBody'),
                openExternal: t('farmer.documentViewer.openExternal'),
                loadFailed: t('farmer.documentViewer.loadFailed'),
                retry: t('farmer.common.retry'),
                imageDescription: t('farmer.documentViewer.imageDescription', { title: reportPreview.title }),
                loading: t('farmer.documentViewer.loading'),
                openInAnotherApp: t('farmer.documentViewer.openInAnotherApp'),
                pageOf: (page, total) => t('farmer.documentViewer.pageOf', { page, total }),
              }}
              onClose={() => setReportPreview(null)}
              onOpenFailed={() =>
                showDialog({
                  title: t('farmer.documentViewer.openFailed.title'),
                  message: t('farmer.documentViewer.openFailed.body'),
                  tone: 'error',
                })
              }
            />
          </ModalSafeArea>
        </Modal>
      ) : null}
    </>
  );
}

/**
 * The lab report's "Preview" action (BR-260), on the attached-report card and on
 * each history row that has a report. Shows a spinner while the signed URL is
 * fetched; disabled while any report is opening.
 */
function ReportPreviewButton({
  test,
  openingReportId,
  onPreviewReport,
}: {
  test: SoilTestRecord;
  openingReportId: string | null;
  onPreviewReport: (test: SoilTestRecord) => void;
}): React.JSX.Element {
  const opening = openingReportId === test.id;
  const disabled = openingReportId !== null;
  return (
    <TouchableOpacity
      style={[styles.previewBtn, disabled && !opening ? styles.previewBtnDisabled : null]}
      activeOpacity={0.75}
      onPress={() => onPreviewReport(test)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={
        opening
          ? t('farmer.profile.soil.reportPreview.opening')
          : t('farmer.profile.soil.reportPreview.a11y', { date: formatDate(test.testDate) })
      }
      accessibilityState={{ disabled, busy: opening }}
      testID={`soilTest.reportPreview.${test.id}`}
    >
      {opening ? (
        <ActivityIndicator size="small" color={P.primary} />
      ) : (
        <Icon name="visibility" size={typography.bodyLarge} color={P.primary} />
      )}
      <Text style={styles.previewBtnText}>{t('farmer.profile.soil.reportPreview.button')}</Text>
    </TouchableOpacity>
  );
}

export interface SoilTestScreenViewProps {
  /** Newest first. */
  tests: SoilTestRecord[];
  healthSummary: SoilHealthSummary | null;
  loading: boolean;
  loadError: boolean;
  /**
   * The resolved farm ('' while it is still being resolved, or when the farmer has
   * none). Upload New Report is disabled while it is '', so the upload form never
   * opens farm-less.
   */
  farmId: string;
  /** The tapped record from Soil Test Records; absent means "the latest test". */
  recordId?: string | undefined;
  /** Re-runs the load after a failure. Without it the error state has no Retry. */
  onRetry?: (() => void) | undefined;
  onNavigateBack: () => void;
  onNavigateToNewSoilTest?: ((farmId: string) => void) | undefined;
  /** The test whose lab report is being opened (its Preview shows a spinner). */
  openingReportId?: string | null | undefined;
  /** Preview a test's attached lab report (BR-260). Without it no Preview button renders. */
  onPreviewReport?: ((test: SoilTestRecord) => void) | undefined;
}

/**
 * Stateless body of the screen, split from the loader so it renders without
 * hooks (and so can be tested in this app's Node-only vitest setup).
 */
export function SoilTestScreenView({
  tests,
  healthSummary,
  loading,
  loadError,
  farmId,
  recordId,
  onRetry,
  onNavigateBack,
  onNavigateToNewSoilTest,
  openingReportId = null,
  onPreviewReport,
}: SoilTestScreenViewProps): React.JSX.Element {
  /**
   * The test on screen: the tapped record when one was passed, else the latest.
   * A recordId that is not among the farm's tests shows "not found" rather than
   * quietly falling back to the latest test -- that fallback was the bug.
   */
  const shownTest = recordId ? (tests.find((test) => test.id === recordId) ?? null) : (tests[0] ?? null);
  const recordNotFound = !!recordId && shownTest === null;
  /** A Preview button only for a test that really has a report, and only when it can be opened. */
  const renderReportPreview = (test: SoilTestRecord) =>
    onPreviewReport && hasLabReport(test) ? (
      <ReportPreviewButton test={test} openingReportId={openingReportId} onPreviewReport={onPreviewReport} />
    ) : null;

  const renderTrendChart = (
    data: number[],
    color: string,
    isDeclining: boolean,
    title: string,
    subtitle: string,
    subtitleColor: string,
  ) => {
    if (data.length < 2) {
      return (
        <View style={styles.trendCard}>
          <View style={styles.trendHeader}>
            <Text style={styles.trendTitle}>{title}</Text>
          </View>
          <Text style={styles.trendEmpty}>{t('farmer.profile.soil.trendNotEnoughData')}</Text>
        </View>
      );
    }

    // Simple line chart using SVG
    const width = 120;
    const height = 40;
    const padding = 5;

    const min = Math.min(...data);
    const max = Math.max(...data);
    const range = max - min || 1;

    const points = data.map((val, index) => {
      const x = padding + (index / (data.length - 1)) * (width - padding * 2);
      const y = height - padding - ((val - min) / range) * (height - padding * 2);
      return { x, y };
    });

    const pointsStr = points.map((p) => `${p.x},${p.y}`).join(' ');

    return (
      <View style={styles.trendCard}>
        <View style={styles.trendHeader}>
          <Text style={styles.trendTitle}>{title}</Text>
          <Icon
            name="trending_up"
            size={16}
            color={color}
            style={isDeclining ? styles.trendIconDeclining : undefined}
          />
        </View>
        <Svg width={width} height={height} style={styles.trendChart}>
          <Polyline points={pointsStr} fill="none" stroke={color} strokeWidth="2" />
          {points.map((p, i) => (
            <Circle key={i} cx={p.x} cy={p.y} r="3" fill={color} />
          ))}
        </Svg>
        {subtitle ? (
          <Text style={[styles.trendSubtitle, { color: subtitleColor }]}>{subtitle}</Text>
        ) : null}
      </View>
    );
  };

  const phChartData = buildTrendSeries(healthSummary?.ph, tests.map((test) => test.ph));
  const ocChartData = buildTrendSeries(
    healthSummary?.organicCarbon,
    tests.map((test) => test.organicCarbonPct),
  );

  // Only a real recorded pH can raise the acidity alert.
  const isPhAcidic = shownTest?.ph != null && shownTest.ph < 6.0;
  const nextDue = shownTest?.nextDueDate ? nextDueText(shownTest.nextDueDate) : null;

  /** A classification badge, rendered only when the server supplied a label. */
  const renderBadge = (label: string | null | undefined, backgroundColor: string, color: string) =>
    label ? (
      <View style={[styles.badge, { backgroundColor }]}>
        <Text style={[styles.badgeText, { color }]}>{label}</Text>
      </View>
    ) : null;

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar barStyle="dark-content" />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity style={styles.navCircleButton} onPress={onNavigateBack}>
          <ChevronLeft size={20} color={P.primary} />
        </TouchableOpacity>
        <View style={styles.headerTitleBox}>
          <Text style={styles.headerTitle}>{t('farmer.profile.soil.title')}</Text>
          <Text style={styles.headerSubtitle}>{t('farmer.profile.soil.headerSubtitle')}</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <ActivityIndicator style={styles.loader} color={P.primary} />
        ) : loadError ? (
          <ErrorState
            title={t('farmer.soil.loadErrorTitle')}
            message={t('farmer.profile.soil.loadError')}
            retryTitle={t('farmer.soil.retry')}
            onRetry={onRetry}
          />
        ) : recordNotFound ? (
          <Text style={styles.emptyText}>{t('farmer.profile.soil.recordNotFound')}</Text>
        ) : (
          <>
            {/* Next Test Card */}
            <View style={styles.dateCard}>
              <Icon name="calendar_today" size={24} color={P.deepGreen} style={styles.dateIcon} />
              <View style={styles.dateInfo}>
                {shownTest ? (
                  <>
                    <Text style={styles.dateTitle}>
                      {t('farmer.profile.soil.testedOn', { date: formatDate(shownTest.testDate) })}
                    </Text>
                    {nextDue ? <Text style={styles.dateSubtitle}>{nextDue}</Text> : null}
                  </>
                ) : (
                  <>
                    <Text style={styles.dateTitle}>{t('farmer.profile.soil.noTestYet')}</Text>
                    <Text style={styles.dateSubtitle}>{t('farmer.profile.soil.noTestYetHint')}</Text>
                  </>
                )}
              </View>
            </View>

            {/*
              Everything below describes a real test. With none on record the date card
              above already says so; a "Latest results" heading over dashes and ideal
              ranges, empty trend cards and an empty history list only read as data.
            */}
            {shownTest ? (
              <>
                {/* Alert Box -- only when a real reading is acidic */}
                {isPhAcidic && (
                  <View style={styles.alertBox}>
                    <Text style={styles.alertIcon}>❗</Text>
                    <View style={styles.alertInfo}>
                      <Text style={styles.alertTitle}>
                        {t('farmer.profile.soil.alertTitle', { value: String(shownTest.ph) })}
                      </Text>
                      <Text style={styles.alertDesc}>{t('farmer.profile.soil.alertDesc')}</Text>
                    </View>
                  </View>
                )}

                <Text style={styles.sectionHeading}>
                  {recordId
                    ? t('farmer.profile.soil.sectionSelectedResults')
                    : t('farmer.profile.soil.sectionLatestResults')}
                </Text>

                {/* Results List */}
                <View style={styles.resultsCard}>
                  {/* Result Item 1: Organic Carbon */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.organicCarbon')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealOrganicCarbon')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={styles.resultValue}>
                        {formatValue(shownTest?.organicCarbonPct)}
                        {shownTest?.organicCarbonPct != null ? <Text style={styles.resultUnit}>%</Text> : null}
                      </Text>
                      {renderBadge(shownTest?.organicCarbonLabel, P.blue50, P.blue800)}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item 2: pH */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.phShort')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealPh')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={[styles.resultValue, { color: isPhAcidic ? P.red800 : P.slate800 }]}>
                        {formatValue(shownTest?.ph)}
                      </Text>
                      {renderBadge(
                        shownTest?.phLabel,
                        isPhAcidic ? P.red50 : colors.brandGreenLight,
                        isPhAcidic ? P.red800 : P.primary,
                      )}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item 3: EC */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.ecShort')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealEc')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={styles.resultValue}>
                        {formatValue(shownTest?.ecDsPerM)}
                        {shownTest?.ecDsPerM != null ? <Text style={styles.resultUnit}>dS/m</Text> : null}
                      </Text>
                      {renderBadge(shownTest?.ecLabel, colors.brandGreenLight, P.primary)}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item: Nitrogen (N) */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.nitrogen')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealNitrogen')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={styles.resultValue}>
                        {formatValue(shownTest?.nitrogenKgPerHa)}
                        {shownTest?.nitrogenKgPerHa != null ? <Text style={styles.resultUnit}>kg/ha</Text> : null}
                      </Text>
                      {renderBadge(shownTest?.nitrogenLabel, colors.brandGreenLight, P.primary)}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item: Phosphorus (P) */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.phosphorus')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealPhosphorus')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={styles.resultValue}>
                        {formatValue(shownTest?.phosphorusKgPerHa)}
                        {shownTest?.phosphorusKgPerHa != null ? <Text style={styles.resultUnit}>kg/ha</Text> : null}
                      </Text>
                      {renderBadge(shownTest?.phosphorusLabel, colors.brandGreenLight, P.primary)}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item: Potassium (K) */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.potassium')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealPotassium')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={styles.resultValue}>
                        {formatValue(shownTest?.potassiumKgPerHa)}
                        {shownTest?.potassiumKgPerHa != null ? <Text style={styles.resultUnit}>kg/ha</Text> : null}
                      </Text>
                      {renderBadge(shownTest?.potassiumLabel, colors.brandGreenLight, P.primary)}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item 4: TDS */}
                  <View style={styles.resultItem}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.tdsShort')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.idealTds')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      <Text style={styles.resultValue}>
                        {formatValue(shownTest?.tdsPpm)}
                        {shownTest?.tdsPpm != null ? <Text style={styles.resultUnit}>ppm</Text> : null}
                      </Text>
                      {renderBadge(shownTest?.tdsLabel, colors.brandGreenLight, P.primary)}
                    </View>
                  </View>
                  <View style={styles.divider} />

                  {/* Result Item 5: Lime Status */}
                  <View style={[styles.resultItem, { paddingBottom: 0 }]}>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultName}>{t('farmer.profile.soil.limeStatus')}</Text>
                      <Text style={styles.resultIdeal}>{t('farmer.profile.soil.calcareousness')}</Text>
                    </View>
                    <View style={styles.resultValueBox}>
                      {shownTest?.limeStatus ? (
                        <View style={[styles.badge, { backgroundColor: colors.brandGreenLight, marginLeft: 0 }]}>
                          <Text style={[styles.badgeText, { color: P.primary }]}>{shownTest.limeStatus}</Text>
                        </View>
                      ) : (
                        <Text style={styles.resultValue}>{EMPTY_VALUE}</Text>
                      )}
                    </View>
                  </View>
                </View>

                <Text style={styles.sectionHeading}>{t('farmer.profile.soil.sectionTrend')}</Text>

                <View style={styles.trendRow}>
                  {renderTrendChart(
                    phChartData,
                    P.red800,
                    healthSummary?.ph.trendDirection === 'declining' || isPhAcidic,
                    t('farmer.profile.soil.phShort'),
                    trendLabel(healthSummary?.ph.trendDirection),
                    P.red800,
                  )}
                  {renderTrendChart(
                    ocChartData,
                    P.primary,
                    healthSummary?.organicCarbon.trendDirection === 'declining',
                    t('farmer.profile.soil.organicCarbon'),
                    trendLabel(healthSummary?.organicCarbon.trendDirection),
                    P.midGrey,
                  )}
                </View>

                {/*
                  Only a real attached report is shown, with no invented file name/size.
                  Preview asks the server for a fresh signed read URL (BR-260,
                  GET .../soil-tests/{testId}/report): the upload id alone is private.
                */}
                {hasLabReport(shownTest) ? (
                  <View style={styles.documentCard}>
                    <View style={styles.docIconBox}>
                      <Icon name="description" size={20} color={P.red800} />
                    </View>
                    <View style={styles.docInfo}>
                      <Text style={styles.docName}>{t('farmer.profile.soil.labReportAttached')}</Text>
                      <Text style={styles.docMeta}>{formatDate(shownTest.testDate)}</Text>
                    </View>
                    <View style={styles.docPreviewBox}>{renderReportPreview(shownTest)}</View>
                  </View>
                ) : null}

                <Text style={styles.sectionHeading}>{t('farmer.profile.soil.sectionHistory')}</Text>

                <View style={styles.historyList}>
                  {tests.map((test, index) => (
                    <View key={test.id} style={styles.historyCard}>
                      <View style={styles.historyInfo}>
                        <View style={styles.historyHeaderRow}>
                          <Text style={styles.historyDate}>{formatDate(test.testDate)}</Text>
                          {index === 0 && (
                            <View style={[styles.badge, { backgroundColor: colors.brandGreenLight, paddingVertical: 2, paddingHorizontal: 6 }]}>
                              <Text style={[styles.badgeText, { color: P.primary, fontSize: typography.caption }]}>
                                {t('farmer.profile.soil.badgeLatest')}
                              </Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.historySummary}>
                          {t('farmer.profile.soil.historySummary', {
                            ph: formatValue(test.ph),
                            oc: formatValue(test.organicCarbonPct),
                            ec: formatValue(test.ecDsPerM),
                          })}
                        </Text>
                        {hasLabReport(test) && onPreviewReport ? (
                          <View style={styles.historyPreviewRow}>{renderReportPreview(test)}</View>
                        ) : null}
                      </View>
                      <Text style={styles.chevron}>›</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Sticky Bottom Button */}
      <View style={styles.bottomBar}>
        {/* Disabled until the farm is known, so the upload screen never opens farm-less. */}
        <TouchableOpacity
          style={styles.primaryButton}
          disabled={!farmId}
          onPress={() => {
            if (farmId) onNavigateToNewSoilTest?.(farmId);
          }}
        >
          <Icon name="upload" size={18} color={P.white} style={styles.primaryButtonIcon} />
          <Text style={styles.primaryButtonText}>{t('farmer.profile.soil.uploadNewReport')}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.slate50 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.slate100,
  },
  navCircleButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: P.white,
    borderWidth: 1,
    borderColor: P.slate200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navBackIcon: { color: P.primary, fontSize: typography.headline, lineHeight: 28, marginRight: 2 },
  headerTitleBox: { flex: 1, marginLeft: 16 },
  headerTitle: { color: P.deepGreen, fontSize: typography.title, fontWeight: 'bold' },
  headerSubtitle: { color: P.slate500, fontSize: typography.body, marginTop: 2 },

  scrollContent: {
    padding: 16,
    paddingBottom: 100, // Space for bottom button
  },

  dateCard: {
    flexDirection: 'row',
    backgroundColor: P.white,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  dateIcon: { fontSize: typography.headline, marginRight: 16 },
  dateInfo: { flex: 1 },
  dateTitle: { fontSize: typography.bodyLarge, fontWeight: 'bold', color: P.slate800, marginBottom: 4 },
  dateSubtitle: { fontSize: typography.body, color: P.slate500 },

  alertBox: {
    flexDirection: 'row',
    backgroundColor: P.red50,
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: P.red100,
  },
  alertIcon: { fontSize: typography.title, color: P.red800, marginRight: 12, fontWeight: 'bold' },
  alertInfo: { flex: 1 },
  alertTitle: { fontSize: typography.bodyLarge, fontWeight: 'bold', color: P.red800, marginBottom: 6 },
  alertDesc: { fontSize: typography.body, color: P.red800, lineHeight: 20 },

  sectionHeading: {
    fontSize: typography.bodySmall,
    fontWeight: 'bold',
    color: P.placeholderGrey,
    marginBottom: 12,
    marginLeft: 4,
    textTransform: 'uppercase',
  },

  resultsCard: {
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 24,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  resultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  resultInfo: { flex: 1 },
  resultName: { fontSize: typography.bodyLarge, fontWeight: '600', color: P.slate800, marginBottom: 4 },
  resultIdeal: { fontSize: typography.bodySmall, color: P.slate400 },
  resultValueBox: { flexDirection: 'row', alignItems: 'center' },
  resultValue: { fontSize: typography.title, fontWeight: 'bold', color: P.slate800 },
  resultUnit: { fontSize: typography.bodySmall, fontWeight: '600', color: P.slate500 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginLeft: 12,
  },
  badgeText: { fontSize: typography.caption, fontWeight: 'bold' },
  divider: { height: 1, backgroundColor: P.slate100 },

  trendRow: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  trendCard: {
    flex: 1,
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 12,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  trendHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  trendTitle: { fontSize: typography.body, fontWeight: '600', color: P.slate800 },
  trendIcon: { fontSize: typography.bodyLarge },
  trendIconDeclining: { transform: [{ scaleY: -1 }] },
  trendChart: { marginVertical: 12 },
  trendSubtitle: { fontSize: typography.caption },
  trendEmpty: { fontSize: typography.caption, color: P.slate500, marginTop: 12 },

  loader: { marginTop: 32 },
  emptyText: { fontSize: typography.body, color: P.slate500, textAlign: 'center', paddingVertical: 16 },

  documentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.white,
    borderRadius: 12,
    padding: 12,
    marginBottom: 24,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  docIconBox: {
    width: 40,
    height: 40,
    borderRadius: 8,
    backgroundColor: P.red50,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  docIcon: { fontSize: typography.title },
  docInfo: { flex: 1 },
  docName: { fontSize: typography.body, fontWeight: '600', color: P.slate800, marginBottom: 2 },
  docMeta: { fontSize: typography.bodySmall, color: P.slate500 },

  historyList: { gap: 12 },
  historyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.white,
    borderRadius: 12,
    padding: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  historyInfo: { flex: 1 },
  historyHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  historyDate: { fontSize: typography.bodyLarge, fontWeight: 'bold', color: P.slate800, marginRight: 8 },
  historySummary: { fontSize: typography.body, color: P.slate500 },
  chevron: { fontSize: typography.title, color: P.slate400 },
  historyPreviewRow: { flexDirection: 'row', marginTop: spacing.sm },

  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xsSm,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.md,
    borderRadius: radius.button,
    borderWidth: 1,
    borderColor: P.slate200,
    backgroundColor: P.slate50,
  },
  docPreviewBox: { marginLeft: spacing.sm },
  previewBtnDisabled: { opacity: 0.5 },
  previewBtnText: { fontSize: typography.body, fontWeight: '600', color: P.primary },
  previewModal: { flex: 1, backgroundColor: P.white },

  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: P.white,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: P.slate100,
  },
  primaryButton: {
    backgroundColor: P.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
  },
  primaryButtonIcon: { fontSize: typography.title, marginRight: 8, color: P.white },
  primaryButtonText: { color: P.white, fontSize: typography.bodyLarge, fontWeight: 'bold' },
});
