import React, { useMemo, useState } from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import type { AuditSummaryDto, AuditType } from '../../api/audits';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import {
  adminColors,
  adminOverlay,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { dayRangeFilter, parseDayInput, scoreRangeFilter } from './auditScheduleFormat';
import { dayLabel, tierLabel } from './inspection/inspectionForm';
import { useAuditCompliance, useAuditList, type AuditListFilters } from './useAuditsData';

// ─── SVG Icons ───────────────────────────────────────────────────────────────

function BackArrowIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function SearchIcon({ size = 18, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2" />
      <Path d="M20 20l-4-4" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function HorizontalFilterIcon({ size = 18, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="3.5" y1="8" x2="20.5" y2="8" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
      <Line x1="16" y1="4.5" x2="16" y2="11.5" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
      <Line x1="3.5" y1="16" x2="20.5" y2="16" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
      <Line x1="8" y1="12.5" x2="8" y2="19.5" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

function CalendarIcon({ size = 17, color = adminColors.muted }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="18" rx="3" stroke={color} strokeWidth="1.9" />
      <Line x1="16" y1="2" x2="16" y2="6" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
      <Line x1="8" y1="2" x2="8" y2="6" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
      <Line x1="3" y1="10" x2="21" y2="10" stroke={color} strokeWidth="1.9" />
    </Svg>
  );
}

function ChevronIcon({ isOpen }: { isOpen?: boolean }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      {isOpen ? (
        <Path d="M18 15l-6-6-6 6" stroke={adminColors.muted} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <Path d="M6 9l6 6 6-6" stroke={adminColors.muted} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </Svg>
  );
}

function CloseIcon({ size = 20, color = adminColors.ink }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ─── Interfaces ─────────────────────────────────────────────────────────────

export interface HistoryAuditItem {
  id: string;
  code: string;
  farmerName: string;
  redFlagged: boolean;
  auditType: string;
  date: string;
  score: string;
  findings: string;
  tier: string;
}

export interface CorrectiveActionItem {
  id: string;
  code: string;
  fndCode: string;
  badge: string;
}

export interface AuditHistoryComplianceScreenProps {
  can?: Can | undefined;
  onBack: () => void;
  onSelectAudit?: ((audit: HistoryAuditItem) => void) | undefined;
  /**
   * Not wired yet: there is no corrective-actions endpoint, so the screen has
   * no CorrectiveActionItem to pass. Kept so the navigation contract does not
   * change when that read exists; the card is non-interactive until then.
   */
  onSelectCorrectiveAction?: ((action: CorrectiveActionItem) => void) | undefined;
}

const AUDIT_TYPE_OPTIONS: readonly (AuditType | null)[] = [null, 'INTERNAL', 'EXTERNAL'];
const LOAD_MORE_THRESHOLD = 120;

interface HistoryFilters {
  type: AuditType | null;
  dateFrom: string;
  dateTo: string;
  minScore: string;
  maxScore: string;
}

const NO_FILTERS: HistoryFilters = { type: null, dateFrom: '', dateTo: '', minScore: '', maxScore: '' };

function typeLabel(type: AuditType | null): string {
  return type === null ? t('auditFlow.history.all') : t(`auditFlow.type.${type}`);
}

/** What is wrong with the typed filters, or null. A filter that cannot be read is refused, never silently dropped. */
function filterProblem(f: HistoryFilters): string | null {
  if ([f.dateFrom, f.dateTo].some((text) => text.trim() !== '' && parseDayInput(text) === null)) return t('auditFlow.filters.invalidDate');
  return scoreRangeFilter(f.minScore, f.maxScore) === null ? t('auditFlow.filters.invalidScore') : null;
}

function toHistoryItem(item: AuditSummaryDto): HistoryAuditItem {
  return {
    id: item.id,
    code: item.tohfaFarmerId ?? ADMIN_NO_VALUE,
    farmerName: item.farmerName ?? ADMIN_NO_VALUE,
    redFlagged: item.redFlagged,
    auditType: typeLabel(item.auditType),
    date: dayLabel(item.scheduledFor),
    score: t('auditFlow.history.score', {
      score: item.totalScore === null ? ADMIN_NO_VALUE : t('auditFlow.rating.total', { total: item.totalScore, max: item.maxScore }),
    }),
    findings: t('auditFlow.history.findings', { major: item.findingCounts.major, minor: item.findingCounts.minor }),
    tier: t('auditFlow.rating.tier', { tier: item.tier === null ? ADMIN_NO_VALUE : tierLabel(item.tier) }),
  };
}

export function AuditHistoryComplianceScreen({
  can,
  onBack,
  onSelectAudit,
}: AuditHistoryComplianceScreenProps): React.JSX.Element {
  const canView = can ? can('audit.view') : true;

  const [searchQuery, setSearchQuery] = useState('');
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  /** In effect, and as being edited in the sheet. */
  const [applied, setApplied] = useState<HistoryFilters>(NO_FILTERS);
  const [draft, setDraft] = useState<HistoryFilters>(NO_FILTERS);
  const [filterError, setFilterError] = useState<string | null>(null);

  const { data: compliance } = useAuditCompliance({});
  const q = searchQuery.trim();
  const listFilters: AuditListFilters = {
    status: ['COMPLETED'],
    ...(applied.type !== null ? { type: applied.type } : {}),
    ...(q !== '' ? { q } : {}),
    ...dayRangeFilter(applied.dateFrom, applied.dateTo),
    ...(scoreRangeFilter(applied.minScore, applied.maxScore) ?? {}),
  };
  const list = useAuditList(listFilters, { enabled: canView });
  const auditItems = useMemo(() => (canView ? list.items.map(toHistoryItem) : []), [canView, list.items]);

  const completedCount = compliance?.counts?.completedAudits ?? ADMIN_NO_VALUE;
  const redFlaggedCount = compliance?.counts?.redFlaggedAudits ?? ADMIN_NO_VALUE;

  const edit = (patch: Partial<HistoryFilters>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setFilterError(null);
  };
  const openFilters = () => {
    setDraft(applied);
    setFilterError(null);
    setTypeOpen(false);
    setFilterModalVisible(true);
  };
  const applyFilters = () => {
    const problem = filterProblem(draft);
    if (problem !== null) {
      setFilterError(problem);
      return;
    }
    setApplied(draft);
    setFilterModalVisible(false);
  };
  const handleResetFilters = () => {
    setDraft(NO_FILTERS);
    setApplied(NO_FILTERS);
    setFilterModalVisible(false);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (list.hasMore && !list.isLoading && layoutMeasurement.height + contentOffset.y >= contentSize.height - LOAD_MORE_THRESHOLD) {
      list.loadMore();
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ── Header Banner Matching Image 5 ── */}
      <View style={styles.headerBanner}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.headerBackBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('auditFlow.back')}
          >
            <BackArrowIcon />
          </TouchableOpacity>

          <Text style={styles.headerTitle} numberOfLines={1}>
            {t('auditFlow.history.title')}
          </Text>

          <TouchableOpacity
            style={styles.headerFilterBtn}
            testID="history.openFilters"
            onPress={openFilters}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel={t('auditFlow.history.openFilters')}
          >
            <HorizontalFilterIcon />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={200}
      >
        {/* ── Search Bar Matching Image 5 ── */}
        <View style={styles.searchBarContainer}>
          <SearchIcon />
          <TextInput
            style={styles.searchInput}
            testID="history.search"
            maxLength={100}
            placeholder={t('auditFlow.history.search')}
            placeholderTextColor={adminColors.placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
          />
        </View>

        {/* ── Subtitle Count ── */}
        <Text style={styles.countSubtitle}>
          {t('auditFlow.history.count', { completed: completedCount, flagged: redFlaggedCount })}
        </Text>

        {/* ── Audits List ── */}
        <View style={styles.auditsList}>
          {auditItems.length === 0 && list.isLoading ? <AdminLoadingState /> : null}
          {auditItems.length === 0 && !list.isLoading && list.error ? <AdminErrorState error={list.error} onRetry={list.refresh} /> : null}
          {auditItems.length === 0 && !list.isLoading && !list.error ? <AdminEmptyState title={t('auditFlow.filters.none')} /> : null}
          {auditItems.map((item) => {
              const isRedFlag = item.redFlagged;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.auditCard, isRedFlag && styles.auditCardRedBorder]}
                  onPress={() => {
                    if (onSelectAudit) onSelectAudit(item);
                  }}
                  disabled={!onSelectAudit}
                  activeOpacity={0.75}
                >
                  <View style={styles.auditCardTopRow}>
                    <Text style={styles.auditCardTitle}>
                      {t('auditFlow.history.rowTitle', { code: item.code, farmer: item.farmerName })}
                    </Text>

                    <View style={[styles.badgePill, isRedFlag ? styles.badgePillRed : styles.badgePillGreen]}>
                      <Text style={[styles.badgeText, isRedFlag ? styles.badgeTextRed : styles.badgeTextGreen]}>
                        {t(isRedFlag ? 'auditFlow.history.redFlag' : 'auditFlow.history.completed')}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.auditCardSubtitle}>
                    {t('auditFlow.history.rowDetails', {
                      type: item.auditType,
                      date: item.date,
                      score: item.score,
                      findings: item.findings,
                      tier: item.tier,
                    })}
                  </Text>
                </TouchableOpacity>
              );
          })}
        </View>

        {/* ── Corrective Actions Section Matching Image 5 ── */}
        <Text style={styles.sectionHeading}>{t('auditFlow.history.corrective')}</Text>
        <View style={styles.correctiveActionsList}>
          {/*
            There is no corrective-actions endpoint yet, so there is no
            CorrectiveActionItem to hand `onSelectCorrectiveAction`. The card
            stays a plain View — a tappable row with nothing behind it would
            promise a detail screen the data cannot fill.
          */}
          <View style={styles.correctiveActionCard}>
            <Text style={styles.correctiveActionTitle}>{ADMIN_NO_VALUE}</Text>
            <View style={styles.badgePillWarning}>
              <Text style={styles.badgeTextWarning}>{ADMIN_NO_VALUE}</Text>
            </View>
          </View>
        </View>

        {/* ── Red Flag Section Matching Image 5 ── */}
        <Text style={styles.sectionHeading}>{t('auditFlow.history.redFlag')}</Text>
        <View style={styles.redFlagCard}>
          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('auditFlow.history.status')}</Text>
            <Text style={compliance?.counts?.redFlaggedAudits ? styles.statusFlaggedText : styles.tableValue}>
              {compliance?.counts?.redFlaggedAudits ? t('auditFlow.history.flagged') : ADMIN_NO_VALUE}
            </Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('auditFlow.history.setBy')}</Text>
            <Text style={styles.tableValue}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.tableDivider} />

          <View style={styles.tableRow}>
            <Text style={styles.tableLabel}>{t('auditFlow.history.reason')}</Text>
            <Text style={styles.tableValue}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>
      </ScrollView>

      {/* ── Filters Popup Modal ── */}
      <Modal
        visible={filterModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setFilterModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={() => setFilterModalVisible(false)}
          />

          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{t('auditFlow.history.filters')}</Text>
              <TouchableOpacity
                onPress={() => setFilterModalVisible(false)}
                activeOpacity={0.7}
                style={styles.modalCloseBtn}
              >
                <CloseIcon />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalScroll}
              showsVerticalScrollIndicator={false}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {/* Field: Audit Type */}
              <Text style={styles.fieldLabel}>{t('auditFlow.history.type')}</Text>
              <TouchableOpacity
                style={styles.dropdownField}
                testID="history.type"
                onPress={() => setTypeOpen(!typeOpen)}
                activeOpacity={0.7}
              >
                <Text style={styles.dropdownValue}>{typeLabel(draft.type)}</Text>
                <ChevronIcon isOpen={typeOpen} />
              </TouchableOpacity>
              {typeOpen && (
                <View style={styles.dropdownMenu}>
                  <ScrollView
                    style={styles.dropdownScrollView}
                    nestedScrollEnabled
                    showsVerticalScrollIndicator={true}
                  >
                    {AUDIT_TYPE_OPTIONS.map((opt, idx) => {
                      const isSelected = draft.type === opt;
                      return (
                        <TouchableOpacity
                          key={opt ?? 'ALL'}
                          testID={`history.type.${opt ?? 'ALL'}`}
                          style={[
                            styles.dropdownItem,
                            isSelected && styles.dropdownItemActive,
                            idx === AUDIT_TYPE_OPTIONS.length - 1 && styles.dropdownItemLast,
                          ]}
                          onPress={() => {
                            edit({ type: opt });
                            setTypeOpen(false);
                          }}
                          activeOpacity={0.7}
                        >
                          <Text
                            style={[
                              styles.dropdownItemText,
                              isSelected && styles.dropdownItemTextActive,
                            ]}
                          >
                            {typeLabel(opt)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {/* Field: Date Range */}
              <Text style={styles.fieldLabel}>{t('auditFlow.history.dateRange')}</Text>
              <View style={styles.dateInputField}>
                <TextInput
                  style={styles.dateInputText}
                  testID="history.dateFrom"
                  placeholder={t('auditFlow.history.datePlaceholder')}
                  placeholderTextColor={adminColors.placeholder}
                  value={draft.dateFrom}
                  onChangeText={(v) => edit({ dateFrom: v })}
                />
                <CalendarIcon />
              </View>

              <View style={styles.dateInputField}>
                <TextInput
                  style={styles.dateInputText}
                  testID="history.dateTo"
                  placeholder={t('auditFlow.history.datePlaceholder')}
                  placeholderTextColor={adminColors.placeholder}
                  value={draft.dateTo}
                  onChangeText={(v) => edit({ dateTo: v })}
                />
                <CalendarIcon />
              </View>

              {/* Field: Score Range */}
              <Text style={styles.fieldLabel}>{t('auditFlow.history.scoreRange')}</Text>
              <View style={styles.modalButtonsRow}>
                <TextInput
                  style={[styles.numericInput, styles.halfFlex]}
                  testID="history.minScore"
                  placeholder={t('auditFlow.history.min')}
                  placeholderTextColor={adminColors.placeholder}
                  keyboardType="numeric"
                  value={draft.minScore}
                  onChangeText={(v) => edit({ minScore: v })}
                />
                <TextInput
                  style={[styles.numericInput, styles.halfFlex]}
                  testID="history.maxScore"
                  placeholder={t('auditFlow.history.max')}
                  placeholderTextColor={adminColors.placeholder}
                  keyboardType="numeric"
                  value={draft.maxScore}
                  onChangeText={(v) => edit({ maxScore: v })}
                />
              </View>
              {filterError !== null ? <Text style={styles.filterError}>{filterError}</Text> : null}
            </ScrollView>

            <View style={styles.modalButtonsRow}>
              <TouchableOpacity
                style={styles.resetBtn}
                onPress={handleResetFilters}
                activeOpacity={0.7}
              >
                <Text style={styles.resetBtnText}>{t('auditFlow.history.reset')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.applyBtn}
                testID="history.apply"
                onPress={applyFilters}
                activeOpacity={0.7}
              >
                <Text style={styles.applyBtnText}>{t('auditFlow.history.apply')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  headerBanner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.md,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    flex: 1,
  },
  headerFilterBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl * 2,
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    height: 48,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  searchInput: {
    ...adminType.body,
    color: adminColors.ink,
    flex: 1,
    marginLeft: 8,
    paddingVertical: 0,
  },
  countSubtitle: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: adminSpacing.md,
  },
  auditsList: {
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.lg,
  },
  auditCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  auditCardRedBorder: {
    borderColor: adminColors.danger.text,
  },
  auditCardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  auditCardTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    flex: 1,
    marginRight: 8,
  },
  badgePill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: adminRadius.full,
  },
  badgePillGreen: {
    backgroundColor: adminColors.success.bg,
  },
  badgePillRed: {
    backgroundColor: adminColors.danger.bg,
  },
  badgeText: {
    ...adminType.caption,
  },
  badgeTextGreen: {
    color: adminColors.success.text,
  },
  badgeTextRed: {
    color: adminColors.danger.text,
  },
  auditCardSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
  },
  sectionHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
  },
  correctiveActionsList: {
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.lg,
  },
  correctiveActionCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  correctiveActionTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  badgePillWarning: {
    backgroundColor: adminColors.warning.bg,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: adminRadius.full,
  },
  badgeTextWarning: {
    ...adminType.caption,
    color: adminColors.warning.text,
  },
  redFlagCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.sm,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
  },
  tableLabel: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  tableValue: {
    ...adminType.body,
    color: adminColors.ink,
    textAlign: 'right',
    flex: 1,
    marginLeft: 10,
  },
  statusFlaggedText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.danger.text,
  },
  tableDivider: {
    height: 1,
    backgroundColor: adminColors.border,
    opacity: 0.5,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: adminOverlay.scrim,
  },
  modalBackdrop: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: adminColors.card,
    borderTopLeftRadius: adminRadius.xl,
    borderTopRightRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.lg,
    paddingBottom: adminSpacing.xl,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: adminSpacing.md,
  },
  modalTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  modalCloseBtn: {
    padding: 4,
  },
  modalScroll: {
    marginBottom: adminSpacing.md,
  },
  fieldLabel: {
    ...adminType.caption,
    color: adminColors.ink,
    marginBottom: 6,
    marginTop: 8,
  },
  dropdownField: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    marginBottom: adminSpacing.xs,
  },
  dropdownValue: {
    ...adminType.body,
    color: adminColors.ink,
  },
  dropdownMenu: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    marginTop: 2,
    marginBottom: adminSpacing.sm,
    maxHeight: 200,
    overflow: 'hidden',
    ...adminShadow.sm,
  },
  dropdownScrollView: {
    maxHeight: 200,
  },
  dropdownItem: {
    paddingVertical: 10,
    paddingHorizontal: adminSpacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: adminColors.border,
  },
  dropdownItemLast: {
    borderBottomWidth: 0,
  },
  dropdownItemActive: {
    backgroundColor: adminColors.brandTint,
  },
  dropdownItemText: {
    ...adminType.body,
    color: adminColors.ink,
  },
  dropdownItemTextActive: {
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  dateInputField: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    marginBottom: adminSpacing.xs,
  },
  dateInputText: {
    ...adminType.body,
    color: adminColors.ink,
    flex: 1,
  },
  filterError: {
    ...adminType.rowMeta,
    color: adminColors.danger.text,
    marginTop: adminSpacing.sm,
  },
  numericInput: {
    borderWidth: 1,
    borderColor: adminColors.border,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    paddingHorizontal: adminSpacing.md,
    height: 44,
    marginBottom: adminSpacing.xs,
    ...adminType.body,
    color: adminColors.ink,
  },
  halfFlex: {
    flex: 1,
  },
  modalButtonsRow: {
    flexDirection: 'row',
    columnGap: 10,
    marginTop: 6,
  },
  applyBtn: {
    flex: 1,
    height: 44,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    ...adminType.rowTitle,
    color: adminColors.onBrand,
  },
  resetBtn: {
    flex: 1,
    height: 44,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
});
