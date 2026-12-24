/**
 * The design's Listing Approval Queue (origin/tofhafarmfin-rbac
 * screens/dashboard/ListingApprovalQueueScreen.tsx, "Screen 44"), on the live
 * GET /admin/listings queue. Same look: round back button, title, "N listings
 * awaiting review", grade tabs, cards with Approve / Counter / Reject.
 *
 * Live, not fixtures: rows come from useListingQueue (PENDING_APPROVAL only).
 * The grade tabs filter the rows loaded so far (the API has no grade filter);
 * scrolling near the end loads the next page.
 *
 * Writes: Approve sends at once (as the design's card did) with the host's
 * warehouse as the purchase-order destination; Reject and Counter open a sheet
 * for the fields the spec requires. A success toast is raised only from the
 * write's onDone (after the server answered); a failure shows its
 * adminErrorKey string.
 *
 * Not in the design and added only as required states: loading, error (tap to
 * retry), empty, no access, and the action error banner. UI polish: the title
 * sits in the header beside a 44dp back button, grade tabs carry their row
 * counts, pull-to-refresh reloads the queue (or the one listing), and the
 * single-listing details panel shows the status as a toned badge.
 */
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Icon, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { adminErrorKey } from '../../api/errors';
import { QUEUE_STATUS, type AdminListingDto, type ListingQueueRow } from '../../api/listings';
import { useWarehouseOptions } from '../warehouse/shared/useWarehouseOptions';
import { useAdminListing, useApproveListing, useListingQueue, useRejectListing, useSendCounterOffer } from '../../api/listingsHooks';
import { BuildingWarehouseIcon } from '../../components/AdminIcons';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import type { ToastData } from '../../components/TohfaToast';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminSpacing } from '../../theme';
import { CounterSheet, RejectSheet } from './ListingActionSheets';
import { ListingQueueCard } from './ListingQueueCard';
import { approvedToast, counterSentToast, gradeLabel, rejectedToast } from './listingsLabels';
import {
  approveBody,
  countByGrade,
  filterByGrade,
  GRADE_TABS,
  listingAccess,
  listingDetailLines,
  listingStatusTone,
  type GradeTab,
} from './listingsLogic';
import { styles } from './listingsStyles';

/** How close to the bottom (px) a scroll must get before the next page loads. Layout only. */
const LOAD_MORE_EDGE = adminSpacing.modalGap * 2;
/** Icon size inside 44dp controls. Layout only. */
const ICON = adminSpacing.lg + adminSpacing.xs;

export interface ListingApprovalQueueScreenProps {
  can: Can;
  onBack: () => void;
  warehouseId?: string | undefined;
  showToast: (toast: ToastData) => void;
  /**
   * Open on this one listing (GET /admin/listings/{id}) instead of the queue:
   * the Super Admin Approvals Inbox row. Same card, same Approve / Counter /
   * Reject, plus the listing's reference, status and submitted date.
   */
  focusListingId?: string | undefined;
}

type Sheet = { kind: 'reject'; row: ListingQueueRow } | { kind: 'counter'; row: ListingQueueRow } | null;

function errorText(err: unknown): string | null {
  return err === null || err === undefined ? null : t(adminErrorKey(err));
}

export function ListingApprovalQueueScreen({ can, onBack, warehouseId, showToast, focusListingId }: ListingApprovalQueueScreenProps) {
  const access = listingAccess(can);
  const [grade, setGrade] = useState<GradeTab>('ALL');
  const [sheet, setSheet] = useState<Sheet>(null);

  const focused = focusListingId !== undefined;
  const list = useListingQueue(warehouseId, { enabled: access.view && !focused });
  const single = useAdminListing(warehouseId, focusListingId, { enabled: access.view });
  const approve = useApproveListing({ enabled: access.approve });
  const reject = useRejectListing({ enabled: access.reject });
  const counter = useSendCounterOffer({ enabled: access.counter });
  const busy = approve.isPending || reject.isPending || counter.isPending;
  // POST /approve requires a destination warehouse. A caller with one (Sub admin) passes it in; Super Admin and
  // TOHFA Admin have none, so they pick it here (nothing is preselected: a wrong default would route the goods wrong).
  const needsPicker = warehouseId === undefined && access.approve;
  const warehouses = useWarehouseOptions({ enabled: needsPicker && can('warehouse.all.view') });
  const [pickedWarehouse, setPickedWarehouse] = useState<string | undefined>(undefined);
  const destination = approveBody(warehouseId ?? pickedWarehouse);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheet !== null) setSheet(null);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [sheet, onBack]);

  const rows = !access.view
    ? []
    : focused
      ? single.row === undefined
        ? []
        : [single.row]
      : filterByGrade(list.items, grade);

  const onApprove = (row: ListingQueueRow) => {
    if (destination === null || busy) return;
    approve.run(row.id, destination, () => {
      approve.finish();
      showToast(approvedToast(row.cropName));
    });
  };

  const openSheet = (next: Exclude<Sheet, null>) => {
    if (busy) return;
    (next.kind === 'reject' ? reject : counter).finish();
    setSheet(next);
  };

  const closeSheet = () => {
    if (sheet?.kind === 'reject') reject.finish();
    if (sheet?.kind === 'counter') counter.finish();
    setSheet(null);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (!focused && list.hasMore && layoutMeasurement.height + contentOffset.y >= contentSize.height - LOAD_MORE_EDGE) list.loadMore();
  };

  const approveError = errorText(approve.error);

  const counts = countByGrade(list.items);
  const refreshing = focused ? single.isRefreshing === true : list.isRefreshing;
  const onRefresh = focused ? single.refresh : list.refresh;
  const showPicker = needsPicker && (!focused || single.row?.status === QUEUE_STATUS);

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={adminColors.canvas} />

      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          style={styles.backBtn}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={t('listingsAdmin.back')}
          testID="listingsAdmin.back"
        >
          <Icon name="arrow_back" size={ICON} color={adminColors.ink} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
            {t(focused ? 'listingsAdmin.detail.title' : 'listingsAdmin.title')}
          </Text>
          {focused ? (
            <Text style={styles.subtitle} numberOfLines={1} testID="listingsAdmin.detail.reference">
              {single.dto?.listingNumber ?? t('listingsAdmin.noValue')}
            </Text>
          ) : (
            <Text style={styles.subtitle} numberOfLines={1}>
              {rows.length === 1 ? t('listingsAdmin.subtitle.one') : t('listingsAdmin.subtitle.other', { count: rows.length })}
            </Text>
          )}
        </View>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onScroll={onScroll}
        scrollEventThrottle={200}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          access.view ? (
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
          ) : undefined
        }
        testID="listingsAdmin.scroll"
      >
        {focused || !access.view ? null : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContainer} style={styles.tabsScroll}>
            {GRADE_TABS.map((tab) => {
              const isActive = grade === tab;
              return (
                <TouchableOpacity
                  key={tab}
                  onPress={() => setGrade(tab)}
                  style={[styles.tab, isActive && styles.tabActive]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isActive }}
                  testID={`listingsAdmin.tab.${tab}`}
                >
                  <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{gradeLabel(tab)}</Text>
                  <View style={[styles.tabCount, isActive && styles.tabCountActive]}>
                    <Text style={[styles.tabCountText, isActive && styles.tabCountTextActive]}>{counts[tab]}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {showPicker ? (
          <View style={styles.deliverToCard} testID="listingsAdmin.deliverTo">
            <View style={styles.deliverToHead}>
              <BuildingWarehouseIcon size={ICON} color={adminColors.brandDeep} />
              <Text style={styles.deliverToLabel}>{t('listingsAdmin.deliverTo')}</Text>
            </View>
            {warehouses.options.length === 0 ? (
              <Text style={styles.deliverToHint}>
                {warehouses.isLoading ? t('listingsAdmin.deliverToLoading') : t('listingsAdmin.deliverToNone')}
              </Text>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.deliverToTabsContainer}
                style={styles.deliverToTabs}
              >
                {warehouses.options.map((w) => {
                  const isActive = pickedWarehouse === w.warehouseId;
                  return (
                    <TouchableOpacity
                      key={w.warehouseId}
                      onPress={() => setPickedWarehouse(w.warehouseId)}
                      style={[styles.tab, isActive && styles.tabActive]}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive }}
                      testID={`listingsAdmin.deliverTo.${w.warehouseCode}`}
                    >
                      {isActive ? <Icon name="check" size={ICON - adminSpacing.xs} color={adminColors.onBrand} /> : null}
                      <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{w.warehouseName}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
            {destination === null && warehouses.options.length > 0 ? (
              <Text style={styles.deliverToHint}>{t('listingsAdmin.deliverToPick')}</Text>
            ) : null}
          </View>
        ) : null}

        {approveError === null ? null : (
          <View style={styles.errorBanner} testID="listingsAdmin.actionError" accessibilityRole="alert">
            <Icon name="error_outline" size={ICON} color={adminColors.danger.text} />
            <Text style={styles.errorText}>{approveError}</Text>
          </View>
        )}

        <QueueBody
          viewAllowed={access.view}
          isLoading={focused ? single.isLoading : list.isLoading}
          error={focused ? single.error : list.error}
          isEmpty={rows.length === 0}
          onRetry={focused ? single.refresh : list.refresh}
        >
          <View style={styles.listingList}>
            {rows.map((row) => (
              <ListingQueueCard
                key={row.id}
                row={row}
                access={access}
                canApprove={destination !== null}
                busy={busy}
                onApprove={onApprove}
                onCounter={(r) => openSheet({ kind: 'counter', row: r })}
                onReject={(r) => openSheet({ kind: 'reject', row: r })}
              />
            ))}
          </View>
          {focused && single.dto !== undefined ? <ListingDetailLines dto={single.dto} /> : null}
        </QueueBody>
      </ScrollView>

      {sheet?.kind === 'reject' ? (
        <RejectSheet
          row={sheet.row}
          isPending={reject.isPending}
          errorText={errorText(reject.error)}
          onCancel={closeSheet}
          onConfirm={(body) =>
            reject.run(sheet.row.id, body, () => {
              reject.finish();
              setSheet(null);
              showToast(rejectedToast(sheet.row.cropName));
            })
          }
        />
      ) : null}

      {sheet?.kind === 'counter' ? (
        <CounterSheet
          row={sheet.row}
          isPending={counter.isPending}
          errorText={errorText(counter.error)}
          onCancel={closeSheet}
          onConfirm={(body) =>
            counter.run(sheet.row.id, body, () => {
              counter.finish();
              setSheet(null);
              showToast(counterSentToast(sheet.row.cropName));
            })
          }
        />
      ) : null}
    </SafeAreaView>
  );
}

interface QueueBodyProps {
  viewAllowed: boolean;
  isLoading: boolean;
  error: unknown;
  isEmpty: boolean;
  onRetry: () => void;
  children: React.ReactNode;
}

function QueueBody({ viewAllowed, isLoading, error, isEmpty, onRetry, children }: QueueBodyProps) {
  if (!viewAllowed) return <StateBox icon="lock" text={t('listingsAdmin.state.noAccess')} />;
  if (isLoading) {
    return (
      <View style={styles.stateBox} accessibilityRole="progressbar">
        <ActivityIndicator size="large" color={adminColors.brand} />
        <Text style={styles.stateText}>{t('listingsAdmin.state.loading')}</Text>
      </View>
    );
  }
  if (error !== null && error !== undefined && isEmpty) {
    return (
      <TouchableOpacity
        onPress={onRetry}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityHint={t('listingsAdmin.state.retry')}
        testID="listingsAdmin.state.retry"
      >
        <StateBox icon="error_outline" tone="error" text={t(adminErrorKey(error))}>
          <View style={styles.stateRetry}>
            <Text style={styles.stateRetryText}>{t('listingsAdmin.state.tryAgain')}</Text>
          </View>
        </StateBox>
      </TouchableOpacity>
    );
  }
  if (isEmpty) return <StateBox icon="inbox" text={t('listingsAdmin.state.empty')} />;
  return <>{children}</>;
}

/** The single-listing view's extra lines: what the queue card does not show. A value the API did not send is the dash. */
function ListingDetailLines({ dto }: { dto: AdminListingDto }) {
  const lines = listingDetailLines(dto, new Date());
  const tone = listingStatusTone(dto.status);
  return (
    <View style={styles.detailBox} testID="listingsAdmin.detail.lines">
      <Text style={styles.detailHeading} accessibilityRole="header">
        {t('listingsAdmin.detail.section')}
      </Text>
      {lines.map((line) => (
        <View key={line.id} style={styles.detailRow} testID={`listingsAdmin.detail.${line.id}`}>
          <Text style={styles.detailLabel}>{t(line.label)}</Text>
          {line.id === 'status' ? (
            <AdminStatusBadge label={line.value} tone={tone === 'neutral' ? undefined : tone} style={styles.detailBadge} />
          ) : (
            <Text style={styles.detailValue}>{line.value}</Text>
          )}
        </View>
      ))}
    </View>
  );
}

function StateBox({ icon, text, tone, children }: { icon: string; text: string; tone?: 'error'; children?: React.ReactNode }) {
  const isError = tone === 'error';
  return (
    <View style={[styles.stateBox, isError && styles.stateBoxError]}>
      <View style={[styles.stateIcon, isError && styles.stateIconError]}>
        <Icon name={icon} size={ICON + adminSpacing.sm} color={isError ? adminColors.danger.text : adminColors.brand} />
      </View>
      <Text style={styles.stateText}>{text}</Text>
      {children}
    </View>
  );
}
