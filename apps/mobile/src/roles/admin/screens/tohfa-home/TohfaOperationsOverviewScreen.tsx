/**
 * Operations overview, opened from the Home tab's "Operations summary".
 *
 * Client bug fixed by this screen: Operations summary used to open the
 * Inventory tab. The design (origin/tofhafarmfin-rbac
 * AdminOperationsOverviewScreen, `viewMode === 'overview'`) is a dedicated
 * overview: farmers, produce listings, audits, purchases and warehouses.
 *
 * Data: the same live loader the Home uses (useTohfaHomeData), over the
 * default 30-day range. None of these figures is date-ranged (farmer summary,
 * pending listings, active audits, warehouses), so no range picker is shown.
 * A figure with no source is the dash; nothing is invented.
 *
 * Navigation belongs to the host: each section's link is a callback prop,
 * drawn only when passed AND granted by `can` (see tohfaOpsOverviewLogic.ts).
 */
import React, { useEffect, useState } from 'react';
import { BackHandler, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import type { Can } from '../../permissions/can';
import { t } from '../../i18n';
import { adminColors } from '../../theme';
import { BackArrowWhiteIcon } from '../../components/AdminIcons';
import {
  TOHFA_DEFAULT_DATE_RANGE,
  tohfaLastUpdatedText,
  tohfaWarehouseViews,
} from './tohfaHomeLogic';
import { TohfaEmptyCard, TohfaSectionHeader, TohfaSummaryCard, TohfaWarehouseList } from './tohfaHomeParts';
import { useTohfaHomeData } from './useTohfaHomeData';
import { tohfaHomeStyles as styles } from './tohfaHomeStyles';
import { tohfaOpsOverviewStyles as ops } from './tohfaOpsOverviewStyles';
import {
  tohfaOpsOverviewLinkHandler,
  tohfaOpsOverviewSections,
  type TohfaOpsOverviewSectionId,
} from './tohfaOpsOverviewLogic';

export interface TohfaOperationsOverviewProps {
  /** Permission check from /auth/me. Missing denies every link (fail closed). */
  can?: Can | undefined;
  onBack: () => void;
  onOpenFarmers?: (() => void) | undefined;
  onOpenPendingApplications?: (() => void) | undefined;
  onOpenProduceListings?: (() => void) | undefined;
  onOpenAudits?: (() => void) | undefined;
  onOpenPurchaseOrders?: (() => void) | undefined;
  onOpenWarehouses?: (() => void) | undefined;
  /** The clock, for tests. Defaults to now. */
  now?: Date | undefined;
}

export function TohfaOperationsOverviewScreen(props: TohfaOperationsOverviewProps): React.JSX.Element {
  const { can, onBack, now: nowProp } = props;
  const now = nowProp ?? new Date();
  const { data, refresh } = useTohfaHomeData(can, TOHFA_DEFAULT_DATE_RANGE, now);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  // The hook replaces `data` when a load settles; that ends the pull-to-refresh spinner.
  useEffect(() => {
    setRefreshing(false);
  }, [data]);

  const onRefresh = () => {
    // With no `can` the hook loads nothing, so a spinner would never stop.
    if (can) setRefreshing(true);
    refresh();
  };

  const sections = tohfaOpsOverviewSections(data);
  const warehouseItems = tohfaWarehouseViews(data.warehouses);
  const openApplications = tohfaOpsOverviewLinkHandler('applications', can, props);

  const renderSection = (id: TohfaOpsOverviewSectionId) => {
    const section = sections.find((s) => s.id === id);
    if (!section) return null;
    const onOpen = tohfaOpsOverviewLinkHandler(id, can, props);
    return (
      <View key={id} style={styles.sectionContainer}>
        <TohfaSectionHeader
          title={section.title}
          onOpen={onOpen}
          openTestID={`opsOverview.open.${id}`}
          openA11y={section.openA11y}
        />
        <TohfaSummaryCard
          testID={`opsOverview.card.${id}`}
          accessibilityLabel={section.openA11y}
          onPress={undefined}
          rows={section.rows}
        />
        {id === 'farmers' && openApplications ? (
          <TouchableOpacity
            testID="opsOverview.open.applications"
            style={ops.linkRow}
            onPress={openApplications}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={t('tohfaHome.opsOverview.applications.openA11y')}
          >
            <Text style={ops.linkRowLabel}>{t('tohfaHome.opsOverview.applications.label')}</Text>
            <Text style={ops.linkRowAction}>{t('tohfaHome.section.open')}</Text>
          </TouchableOpacity>
        ) : null}
        {id === 'warehouses' ? (
          <View style={styles.summaryListCardSpaced}>
            {warehouseItems.length > 0 ? (
              <TohfaWarehouseList items={warehouseItems} />
            ) : (
              <TohfaEmptyCard text={t('tohfaHome.opsOverview.warehouses.empty')} />
            )}
          </View>
        ) : null}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      <View style={ops.headerBanner}>
        <View style={ops.headerTopRow}>
          <TouchableOpacity
            testID="opsOverview.back"
            style={ops.headerBackBtn}
            onPress={onBack}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={t('tohfaHome.opsOverview.back')}
          >
            <BackArrowWhiteIcon />
            <Text style={ops.headerTitle}>{t('tohfaHome.opsOverview.title')}</Text>
          </TouchableOpacity>
        </View>
      </View>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[adminColors.brand]}
            tintColor={adminColors.brand}
          />
        }
      >
        <Text style={ops.lastUpdated}>{tohfaLastUpdatedText(data.lastUpdatedAt)}</Text>
        {renderSection('farmers')}
        {renderSection('produce')}
        {renderSection('audits')}
        {renderSection('purchases')}
        {renderSection('warehouses')}
        <View style={styles.bottomSpacer} />
      </ScrollView>
    </SafeAreaView>
  );
}
