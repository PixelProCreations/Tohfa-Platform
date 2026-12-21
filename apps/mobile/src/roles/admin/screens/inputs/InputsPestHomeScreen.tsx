import React, { useMemo } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar } from '@tohfa/mobile-ui';

import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { WarningTriangleIcon } from '../../components/AdminIcons';
import { useAdminInputsSummary, useAdminPestLibrarySummary } from '../../api/inputsPestSummaryHooks';
import {
  attentionView,
  canViewInputs,
  canViewPests,
  countText,
  inputActivityRows,
  pestActivityRows,
  type HomeBadgeTone,
} from './inputsPestHomeLogic';
import { canManageWeatherNotes } from './weatherNotesLogic';
import { OverviewDashboardCard, OverviewCardsGrid } from '../../components/OverviewDashboardCard';
import {
  BackArrowIcon,
  LeafIcon,
  AddInputCircleIcon,
  OpenCatalogBoxIcon,
  PestBugIcon,
  GuideBookIcon,
  PestIncidentIcon,
} from './inputsIcons';

export interface InputsPestHomeScreenProps {
  /** Gates the Weather Risk Notes entry (pest.library.manage, BR-310). Fail closed: absent means no entry. */
  can?: Can | undefined;
  onBack?: () => void;
  onNavigateApprovedInputs: () => void;
  onNavigatePestLibrary?: () => void;
  onNavigateApplicationGuides?: () => void;
  onNavigatePestIncidents?: () => void;
  onViewRecentIncident?: () => void;
  onOpenNotifications?: () => void;
  onAddInput?: () => void;
  onNavigateWeatherNotes?: (() => void) | undefined;
}

export function InputsPestHomeScreen({
  can,
  onBack,
  onNavigateApprovedInputs,
  onNavigatePestLibrary,
  onNavigateApplicationGuides,
  onNavigatePestIncidents,
  onViewRecentIncident: _onViewRecentIncident,
  onOpenNotifications: _onOpenNotifications,
  onAddInput,
  onNavigateWeatherNotes,
}: InputsPestHomeScreenProps): React.JSX.Element {
  // BR-310: every admin weather route needs pest.library.manage, so the entry shows only with it.
  const showWeatherNotes = canManageWeatherNotes(can) && onNavigateWeatherNotes !== undefined;

  // BR-312: real counts and latest rows. A request the admin cannot view is never sent (the server decides anyway).
  const viewInputs = canViewInputs(can);
  const viewPests = canViewPests(can);
  const inputsQuery = useAdminInputsSummary({ enabled: viewInputs });
  const pestQuery = useAdminPestLibrarySummary({ enabled: viewPests });
  const inputs = viewInputs ? inputsQuery.data : undefined;
  const pests = viewPests ? pestQuery.data : undefined;
  const loadFailed =
    (viewInputs && inputsQuery.isError && inputs === undefined) || (viewPests && pestQuery.isError && pests === undefined);
  const retry = (): void => {
    if (viewInputs) void inputsQuery.refetch();
    if (viewPests) void pestQuery.refetch();
  };
  const now = useMemo(() => new Date(), [inputsQuery.dataUpdatedAt, pestQuery.dataUpdatedAt]);
  const inputRows = useMemo(() => (inputs ? inputActivityRows(inputs.recent, now) : []), [inputs, now]);
  const pestRows = useMemo(() => (pests ? pestActivityRows(pests.recentPests, now) : []), [pests, now]);
  const attention = inputs ? attentionView(inputs) : undefined;

  return (
    <View style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* Header Banner */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          {onBack ? (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={onBack}
              activeOpacity={0.7}
              accessibilityLabel="Back"
            >
              <BackArrowIcon size={22} color={adminColors.onBrand} />
            </TouchableOpacity>
          ) : null}

          <LeafIcon size={24} color={adminColors.onBrand} />
          <Text style={styles.headerTitle}>Inputs & Pest Management</Text>
        </View>
      </View>

      {/* Scroll Body */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollPad}
        showsVerticalScrollIndicator={false}
      >
        {/* 6 Metric Cards in 3x2 Grid */}
        <OverviewCardsGrid style={styles.kpiGrid}>
          <OverviewDashboardCard
            value={countText(inputs?.total)}
            title="Total Inputs"
            icon="inventory"
            titlePosition="bottom"
            onPress={onNavigateApprovedInputs}
          />
          <OverviewDashboardCard
            value={countText(inputs?.approved)}
            title="Approved Inputs"
            icon="receiving"
            tone="success"
            titlePosition="bottom"
            onPress={onNavigateApprovedInputs}
          />
          <OverviewDashboardCard
            value={countText(inputs?.pending)}
            title="Pending Review"
            icon="orders"
            tone="warning"
            titlePosition="bottom"
            onPress={onNavigateApprovedInputs}
          />
          <OverviewDashboardCard
            value={countText(inputs?.inactive)}
            title="Inactive / Expired"
            icon="alert"
            tone="danger"
            titlePosition="bottom"
            onPress={onNavigateApprovedInputs}
          />
          <OverviewDashboardCard
            value={countText(pests?.pests)}
            title="Pest & Disease Records"
            icon="box"
            titlePosition="bottom"
            onPress={onNavigatePestLibrary}
          />
          <OverviewDashboardCard
            value={countText(pests?.guides)}
            title="Application Guides"
            icon="clipboard"
            titlePosition="bottom"
            onPress={onNavigateApplicationGuides}
          />
        </OverviewCardsGrid>

        {/* Footnote */}
        <Text style={styles.footnote}>
          Inactive / Expired follows the configured status and expiry rules. Where a rule is not defined, the record count is shown without an inferred status.
        </Text>

        {loadFailed ? (
          <TouchableOpacity
            testID="inputsHome.retry"
            style={styles.retryRow}
            onPress={retry}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>{t('inputsPestHome.live.loadError')}</Text>
            <Text style={styles.viewLink}>{t('inputsPestHome.live.retry')}</Text>
          </TouchableOpacity>
        ) : null}

        {/* Section 1: Input Catalog Activity */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Input Catalog Activity</Text>
          <TouchableOpacity onPress={onNavigateApprovedInputs} activeOpacity={0.7}>
            <Text style={styles.viewLink}>View →</Text>
          </TouchableOpacity>
        </View>

        {/* BR-312: the two most recently changed inputs. A dash while loading or after a failed load (the retry line above says which). */}
        {!viewInputs ? (
          <PlainCard testID="inputsHome.activity.noAccess" title={t('inputsCatalog.list.noAccess')} />
        ) : inputs === undefined ? (
          <PlainCard testID="inputsHome.activity.pending" title={ADMIN_NO_VALUE} />
        ) : inputRows.length === 0 ? (
          <PlainCard testID="inputsHome.activity.empty" title={t('inputsPestHome.live.nothingYet')} />
        ) : (
          inputRows.map((row) => (
            <TouchableOpacity
              key={row.id}
              testID={`inputsHome.activity.${row.id}`}
              style={styles.activityCard}
              onPress={onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <View style={styles.cardTopRow}>
                <Text style={styles.cardTitle}>{row.title}</Text>
                <View style={badgeStyle(row.tone).box}>
                  <Text style={badgeStyle(row.tone).text}>{row.badge}</Text>
                </View>
              </View>
              <Text style={styles.cardSubtitle}>{row.subtitle}</Text>
            </TouchableOpacity>
          ))
        )}

        {/* Section 2: Pest & Disease Library */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Pest & Disease Library</Text>
          <TouchableOpacity
            onPress={onNavigatePestLibrary ?? onNavigateApprovedInputs}
            activeOpacity={0.7}
          >
            <Text style={styles.viewLink}>View →</Text>
          </TouchableOpacity>
        </View>

        {/* BR-312: the latest active pest records. */}
        {!viewPests ? (
          <PlainCard testID="inputsHome.pest.noAccess" title={t('pestCatalog.list.noAccess.title')} />
        ) : pests === undefined ? (
          <PlainCard testID="inputsHome.pest.pending" title={ADMIN_NO_VALUE} />
        ) : pestRows.length === 0 ? (
          <PlainCard testID="inputsHome.pest.empty" title={t('inputsPestHome.live.nothingYet')} />
        ) : (
          pestRows.map((row) => (
            <TouchableOpacity
              key={row.id}
              testID={`inputsHome.pest.${row.id}`}
              style={styles.activityCard}
              onPress={onNavigatePestLibrary ?? onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <View style={styles.cardTopRow}>
                <Text style={styles.cardTitle}>{row.title}</Text>
                <View style={styles.badgePublished}>
                  <Text style={styles.badgePublishedText}>{row.badge}</Text>
                </View>
              </View>
              <Text style={styles.cardSubtitle}>{row.subtitle}</Text>
            </TouchableOpacity>
          ))
        )}

        {/* Section 3: Attention Required */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Attention Required</Text>
        </View>

        {/* BR-312: only the input requests waiting for approval; no other attention rule exists. */}
        {!viewInputs ? (
          <PlainCard testID="inputsHome.attention.noAccess" title={t('inputsCatalog.list.noAccess')} />
        ) : attention === undefined ? (
          <PlainCard testID="inputsHome.attention.pending" title={ADMIN_NO_VALUE} />
        ) : !attention.needsAttention ? (
          <PlainCard testID="inputsHome.attention.none" title={attention.title} />
        ) : (
          <TouchableOpacity
            testID="inputsHome.attention.requests"
            style={styles.activityCard}
            onPress={onNavigateApprovedInputs}
            activeOpacity={0.8}
          >
            <View style={styles.cardTopRow}>
              <Text style={styles.cardTitle}>{attention.title}</Text>
              <View style={styles.badgeDanger}>
                <Text style={styles.badgeDangerText}>{attention.badge}</Text>
              </View>
            </View>
            {attention.subtitle !== null ? <Text style={styles.cardSubtitle}>{attention.subtitle}</Text> : null}
          </TouchableOpacity>
        )}

        {/* Section 4: Quick Actions (5 cards) */}
        <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
        </View>

        <View style={styles.quickGrid}>
          {/* Row 1: 3 cards */}
          <View style={styles.quickRow}>
            <TouchableOpacity
              style={styles.quickCard}
              onPress={onAddInput ?? onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <AddInputCircleIcon size={26} color={adminColors.brand} />
              <Text style={styles.quickCardLabel}>Add Input</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickCard}
              onPress={onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <OpenCatalogBoxIcon size={26} color={adminColors.brand} />
              <Text style={styles.quickCardLabel}>Open Catalog</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickCard}
              onPress={onNavigatePestLibrary ?? onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <PestBugIcon size={26} color={adminColors.brand} />
              <Text style={styles.quickCardLabel}>Pest/Disease Library</Text>
            </TouchableOpacity>
          </View>

          {/* Row 2: 2 cards */}
          <View style={styles.quickRow}>
            <TouchableOpacity
              style={styles.quickCard}
              onPress={onNavigateApplicationGuides ?? onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <GuideBookIcon size={26} color={adminColors.brand} />
              <Text style={styles.quickCardLabel}>Create Application Guide</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.quickCard}
              onPress={onNavigatePestIncidents ?? onNavigateApprovedInputs}
              activeOpacity={0.8}
            >
              <PestIncidentIcon size={26} color={adminColors.brand} />
              <Text style={styles.quickCardLabel}>View Pest Incidents</Text>
            </TouchableOpacity>

            {/* BR-310: Weather Risk Notes takes the third slot when allowed; otherwise the invisible placeholder keeps
                the 3-column alignment. */}
            {showWeatherNotes ? (
              <TouchableOpacity
                testID="inputsHome.weatherNotes"
                style={styles.quickCard}
                onPress={onNavigateWeatherNotes}
                activeOpacity={0.8}
                accessibilityRole="button"
              >
                <WarningTriangleIcon size={26} color={adminColors.brand} />
                <Text style={styles.quickCardLabel}>{t('weatherNotes.hub.entry')}</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.quickCardPlaceholder} />
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

/** An activity-style card that carries only a title: loading dash, "Nothing yet", or the no-access line. */
function PlainCard({ title, testID }: { title: string; testID: string }): React.JSX.Element {
  return (
    <View testID={testID} style={styles.activityCard}>
      <Text style={styles.cardTitle}>{title}</Text>
    </View>
  );
}

/** The existing badge styles: approved = green, pending = amber, inactive = the existing danger badge. */
function badgeStyle(tone: HomeBadgeTone): { box: object; text: object } {
  if (tone === 'approved') return { box: styles.badgeApproved, text: styles.badgeApprovedText };
  if (tone === 'pending') return { box: styles.badgePending, text: styles.badgePendingText };
  return { box: styles.badgeDanger, text: styles.badgeDangerText };
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.md,
    paddingHorizontal: adminSpacing.lg,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  backBtn: {
    paddingRight: adminSpacing.xs,
    paddingVertical: adminSpacing.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  scroll: {
    flex: 1,
  },
  scrollPad: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.lg,
  },
  kpiGrid: {
    marginBottom: adminSpacing.xs,
  },
  footnote: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginHorizontal: 4,
    marginTop: 6,
    marginBottom: adminSpacing.md,
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: 4,
    marginBottom: adminSpacing.sm,
  },
  retryText: {
    ...adminType.rowMeta,
    color: adminColors.danger.text,
    flex: 1,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: adminSpacing.md,
    marginBottom: adminSpacing.sm,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
  },
  viewLink: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
  },
  activityCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    padding: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.sm,
    ...adminShadow.sm,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  cardTitle: {
    ...adminType.sectionHead,
    color: adminColors.ink,
  },
  cardSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 2,
  },
  badgeApproved: {
    backgroundColor: adminColors.success.bg,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: 3,
  },
  badgeApprovedText: {
    ...adminType.caption,
    color: adminColors.success.text,
  },
  badgePending: {
    backgroundColor: adminColors.warning.bg,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: 3,
  },
  badgePendingText: {
    ...adminType.caption,
    color: adminColors.warning.text,
  },
  badgePublished: {
    backgroundColor: adminColors.success.bg,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: 3,
  },
  badgePublishedText: {
    ...adminType.caption,
    color: adminColors.success.text,
  },
  badgeDanger: {
    backgroundColor: adminColors.danger.bg,
    borderRadius: adminRadius.sm,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: 3,
  },
  badgeDangerText: {
    ...adminType.caption,
    color: adminColors.danger.text,
  },
  quickGrid: {
    gap: adminSpacing.sm,
  },
  quickRow: {
    flexDirection: 'row',
    gap: adminSpacing.sm,
  },
  quickCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 18,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 105,
    ...adminShadow.sm,
  },
  quickCardPlaceholder: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  quickCardLabel: {
    ...adminType.caption,
    color: adminColors.ink,
    textAlign: 'center',
    marginTop: 10,
  },
});
