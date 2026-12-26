import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';
import { tokens } from '@tohfa/design-tokens';

import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { useCursorList } from '../../api/hooks';
import {
  listPestIncidents,
  type PestIncidentDto,
  type PestIncidentSeverity,
  type PestIncidentsPage,
  type PestIncidentStatus,
} from '../../api/pestIncidents';
import { adminKeys } from '../../api/queryKeys';
import { t, type TranslationKey } from '../../i18n';
import type { Can } from '../../permissions/can';
import { formatAdminDay } from '../../utils/datetime';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { AdminEmptyState, AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import {
  BackArrowIcon,
  FilterSlidersIcon,
  SearchIcon,
} from './inputsIcons';

export type IncidentItem = PestIncidentDto;
export type PestIncidentItem = IncidentItem;

const SEVERITIES: readonly PestIncidentSeverity[] = ['Low', 'Medium', 'High'];
const STATUSES: readonly PestIncidentStatus[] = ['Ongoing', 'Recurring', 'Resolved'];
export const PEST_SEVERITY_LABEL: Record<PestIncidentSeverity, TranslationKey> = {
  Low: 'farmerPestIncidents.filter.low',
  Medium: 'farmerPestIncidents.filter.medium',
  High: 'farmerPestIncidents.filter.high',
};
export const PEST_STATUS_LABEL: Record<PestIncidentStatus, TranslationKey> = {
  Ongoing: 'farmerPestIncidents.filter.ongoing',
  Recurring: 'moduleWiring.pest.recurring',
  Resolved: 'farmerPestIncidents.filter.resolved',
};
const asIs = (row: PestIncidentDto): PestIncidentDto => row;
const denyAll: Can = () => false;

/** Farmers' reported incidents: GET /admin/pest-incidents (BR-223), narrowed by the server. */
export interface FarmerPestIncidentsScreenProps {
  can?: Can | undefined;
  onBack: () => void;
  onSelectIncident: (incident: IncidentItem) => void;
  initialShowFilters?: boolean;
}

export function FarmerPestIncidentsScreen({
  can = denyAll,
  onBack,
  onSelectIncident,
  initialShowFilters = false,
}: FarmerPestIncidentsScreenProps): React.JSX.Element {
  const [searchQuery, setSearchQuery] = useState('');
  const [showFilters, setShowFilters] = useState(initialShowFilters);

  useEffect(() => {
    setShowFilters(initialShowFilters);
  }, [initialShowFilters]);

  const [severity, setSeverity] = useState<PestIncidentSeverity | undefined>(undefined);
  const [status, setStatus] = useState<PestIncidentStatus | undefined>(undefined);

  const allowed = can('farmer.pest.review');
  const q = searchQuery.trim() || undefined;
  const list = useCursorList<PestIncidentDto, PestIncidentDto, PestIncidentsPage>(
    adminKeys.scoped('pestIncidents', undefined, { severity: severity ?? null, status: status ?? null, q: q ?? null }),
    (cursor, signal) => listPestIncidents({ severity, status, q, cursor }, signal),
    asIs,
    { enabled: allowed },
  );
  const summary = list.firstPage?.summary;

  const handleClearFilters = () => {
    setSeverity(undefined);
    setStatus(undefined);
  };

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={onBack}
            activeOpacity={0.7}
            accessibilityLabel="Go back"
          >
            <BackArrowIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>

          <Text style={styles.headerTitle}>Pest Incidents & Treatment</Text>
        </View>

        <Text style={styles.headerSubtitle}>
          {summary === undefined
            ? ADMIN_NO_VALUE
            : t('moduleWiring.pest.subtitle', {
                total: String(summary.total),
                ongoing: String(summary.ongoing),
                recurring: String(summary.recurring),
                resolved: String(summary.resolved),
              })}
        </Text>
      </View>

      {/* Scroll Container */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* Filter Section */}
        {showFilters && (
          <View style={styles.filtersContainer}>
            <View style={styles.filtersHeaderRow}>
              <FilterSlidersIcon size={18} color={adminColors.brandDeep} />
              <Text style={styles.filtersHeaderTitle}>{t('farmerPestIncidents.filters.title')}</Text>
            </View>

            <Text style={styles.filterGroupLabel}>{t('farmerPestIncidents.filter.severity')}</Text>
            <View style={styles.chipRow}>
              {[undefined, ...SEVERITIES].map((value) => (
                <FilterChip
                  key={value ?? 'All'}
                  testID={`pestIncidents.severity.${value ?? 'All'}`}
                  label={t(value === undefined ? 'farmerPestIncidents.filter.all' : PEST_SEVERITY_LABEL[value])}
                  active={severity === value}
                  onPress={() => setSeverity(value)}
                />
              ))}
            </View>

            <Text style={styles.filterGroupLabel}>{t('farmerPestIncidents.filter.status')}</Text>
            <View style={styles.chipRow}>
              {[undefined, ...STATUSES].map((value) => (
                <FilterChip
                  key={value ?? 'All'}
                  testID={`pestIncidents.status.${value ?? 'All'}`}
                  label={t(value === undefined ? 'farmerPestIncidents.filter.all' : PEST_STATUS_LABEL[value])}
                  active={status === value}
                  onPress={() => setStatus(value)}
                />
              ))}
            </View>

            <View style={styles.filterActionRow}>
              <TouchableOpacity
                style={styles.applyBtn}
                onPress={() => setShowFilters(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.applyBtnText}>{t('farmerPestIncidents.filter.apply')}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.clearBtn}
                onPress={handleClearFilters}
                activeOpacity={0.8}
              >
                <Text style={styles.clearBtnText}>{t('farmerPestIncidents.filter.clear')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Search Bar */}
        {!showFilters && (
          <View style={styles.searchBar}>
            <SearchIcon size={18} color={adminColors.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder={t('moduleWiring.pest.search')}
              placeholderTextColor={adminColors.placeholder}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            <TouchableOpacity
              testID="pestIncidents.filters"
              onPress={() => setShowFilters(true)}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <FilterSlidersIcon size={20} color={adminColors.brand} />
            </TouchableOpacity>
          </View>
        )}

        {!showFilters && list.items.length > 0 ? (
          <Text style={styles.recordsCountText}>{t('moduleWiring.pest.count', { count: String(list.items.length) })}</Text>
        ) : null}
        {showFilters ? null : !allowed ? (
          <AdminEmptyState title={t('moduleWiring.pest.noAccess')} subtitle={t('moduleWiring.pest.noAccessSub')} />
        ) : list.isLoading ? (
          <AdminLoadingState variant="list" screenName="pest-incidents" />
        ) : list.error && list.items.length === 0 ? (
          <AdminErrorState error={list.error} onRetry={list.refresh} />
        ) : list.items.length === 0 ? (
          <AdminEmptyState title={t('moduleWiring.pest.empty')} subtitle={t('moduleWiring.pest.emptySub')} />
        ) : (
          <View style={styles.listContainer}>
            {list.items.map((incident) => {
              const isResolved = incident.status === 'Resolved';
              return (
                <TouchableOpacity
                  key={incident.id}
                  testID={`pestIncidents.row.${incident.id}`}
                  style={styles.incidentCard}
                  onPress={() => onSelectIncident(incident)}
                  activeOpacity={0.85}
                >
                  <View style={styles.cardIdRow}>
                    <Text style={styles.cardIdTitle}>
                      {incident.tohfaFarmerId} · {incident.farmerName}
                    </Text>
                    <View style={[styles.statusBadge, isResolved ? styles.badgeResolved : styles.badgeOngoing]}>
                      <Text style={[styles.badgeText, isResolved ? styles.badgeTextResolved : styles.badgeTextOngoing]}>
                        {t(PEST_STATUS_LABEL[incident.status])}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.cardMutedMeta, { marginTop: adminSpacing.xs }]}>
                    {t('moduleWiring.pest.meta', {
                      crop: incident.cropLabel ?? ADMIN_NO_VALUE,
                      plot: incident.plotName,
                      pest: incident.pestName,
                      severity: t(PEST_SEVERITY_LABEL[incident.severity]),
                    })}
                  </Text>
                  <Text style={styles.cardMutedMeta}>
                    {t('moduleWiring.pest.reported', { date: formatAdminDay(incident.detectedOn) })}
                    {incident.resolvedAt ? ` · ${t('moduleWiring.pest.resolved', { date: formatAdminDay(incident.resolvedAt) })}` : ''}
                  </Text>
                  <View style={styles.cardActionsRow}>
                    <Text style={styles.cardActionLinkText}>{t('moduleWiring.pest.view')}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
            {list.hasMore ? (
              <TouchableOpacity onPress={list.loadMore} activeOpacity={0.7} accessibilityRole="button">
                <Text style={styles.cardActionLinkText}>{t('moduleWiring.pest.more')}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        )}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </View>
  );
}

function FilterChip({ label, active, testID, onPress }: { label: string; active: boolean; testID: string; onPress: () => void }) {
  return (
    <TouchableOpacity testID={testID} style={[styles.filterChip, active && styles.filterChipActive]} onPress={onPress} activeOpacity={0.75}>
      <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.lg,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: adminSpacing.xs,
  },
  backBtn: {
    paddingRight: 6,
    paddingVertical: adminSpacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    flex: 1,
    ...adminType.title,
    color: adminColors.onBrand,
    marginLeft: 6,
  },
  filterBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerSubtitle: {
    ...adminType.caption,
    color: adminColors.brandTint,
    marginTop: adminSpacing.xs,
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.xl,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    minHeight: tokens.size.adminButtonHeight,
    marginBottom: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  searchInput: {
    flex: 1,
    ...adminType.readableBody,
    color: adminColors.ink,
    paddingVertical: adminSpacing.xs,
  },
  recordsCountText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    marginBottom: adminSpacing.sm,
  },
  listContainer: {
    gap: adminSpacing.md,
  },
  incidentCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
    ...adminShadow.sm,
  },
  cardMutedMeta: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    lineHeight: 18,
  },
  cardIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 6,
  },
  cardIdTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    marginTop: 6,
  },
  cardActionLinkText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  incidentIdText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    marginBottom: adminSpacing.xs,
  },
  incidentSubline: {
    ...adminType.caption,
    color: adminColors.muted,
    marginBottom: adminSpacing.sm,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  severityBadge: {
    borderRadius: adminRadius.xs,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 3,
  },
  statusBadge: {
    borderRadius: adminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  badgeText: {
    ...adminType.caption,
  },
  badgeMedium: {
    backgroundColor: adminColors.warning.bg,
  },
  badgeTextMedium: {
    color: adminColors.warning.text,
  },
  badgeHigh: {
    backgroundColor: adminColors.danger.bg,
  },
  badgeTextHigh: {
    color: adminColors.danger.text,
  },
  badgeLow: {
    backgroundColor: adminColors.success.bg,
  },
  badgeTextLow: {
    color: adminColors.success.text,
  },
  badgeOngoing: {
    backgroundColor: adminColors.warning.bg,
  },
  badgeTextOngoing: {
    color: adminColors.warning.text,
  },
  badgeResolved: {
    backgroundColor: adminColors.success.bg,
  },
  badgeTextResolved: {
    color: adminColors.success.text,
  },
  detectedDateText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  filtersContainer: {
    paddingTop: adminSpacing.xs,
    marginBottom: adminSpacing.xl,
  },
  filtersHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.md,
  },
  filtersHeaderTitle: {
    ...adminType.title,
    color: adminColors.brandDeep,
  },
  filterGroupLabel: {
    ...adminType.caption,
    fontWeight: '700',
    color: adminColors.ink,
    marginTop: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  filterChip: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: adminSpacing.sm,
  },
  filterChipActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  filterChipText: {
    ...adminType.body,
    fontWeight: '600',
    color: adminColors.ink,
  },
  filterChipTextActive: {
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  filterActionRow: {
    flexDirection: 'row',
    gap: adminSpacing.md,
    marginTop: adminSpacing.lg,
  },
  applyBtn: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    paddingVertical: adminSpacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
  clearBtn: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtnText: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  bottomSpacer: {
    height: adminSpacing.xxl,
  },
});
