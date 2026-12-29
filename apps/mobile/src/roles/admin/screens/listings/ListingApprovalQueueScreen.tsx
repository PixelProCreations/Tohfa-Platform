/**
 * The design's Listing Approval Queue (origin/tofhafarmfin-rbac
 * screens/dashboard/ListingApprovalQueueScreen.tsx, "Screen 44"), on the live
 * GET /admin/listings queue. Same look: round back button, title, "N listings
 * awaiting review", grade tabs, cards with Approve / Counter / Reject.
 *
 * Live, not fixtures: rows come from useListingQueue. The grade tabs filter
 * the rows loaded so far (the API has no grade filter); scrolling near the end
 * loads the next page. Two views on the same tab style: listings awaiting
 * review (PENDING_APPROVAL) and countered ones (COUNTER_OFFERED, offer
 * embedded), which otherwise drop out of the queue. With `focus` the screen
 * shows the one listing the host opened (GET /admin/listings/{id}), with its
 * reference, status, submitted date and rounds under the card. Grade tabs carry
 * the count of loaded rows; pulling down re-reads what is shown.
 *
 * Destination (BR-332, listingsLogic approveDestinationMode): a host-given
 * warehouse is used as is; a caller with `warehouse.all.view` picks one here
 * (nothing preselected: a wrong default would route the goods wrong); a caller
 * without it does not choose: no warehouseId is sent and the card says where
 * it goes, read-only.
 *
 * Writes: Approve sends at once for a plain pending listing (as the design's
 * card did); a listing under negotiation is confirmed first with the terms the
 * server applies (BR-332). Reject and Counter open a sheet for the fields the
 * spec requires. A success toast is raised only from the write's onDone; a
 * failure shows its adminErrorKey string plus what it means for the listing,
 * and a failure that means the listing changed (own listing routed away,
 * gone, already decided) re-reads the list.
 *
 * Not in the design and added only as required states: loading, error (tap to
 * retry), empty, no access, and the action error banner.
 */
import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, RefreshControl, ScrollView, Text, TouchableOpacity, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Icon, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { adminErrorKey } from '../../api/errors';
import type { AdminListingDto, ListingQueueRow } from '../../api/listings';
import { useWarehouseOptions } from '../warehouse/shared/useWarehouseOptions';
import { useApproveListing, useListingQueue, useRejectListing, useSendCounterOffer } from '../../api/listingsHooks';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import type { ToastData } from '../../components/TohfaToast';
import { t } from '../../i18n';
import type { Can } from '../../permissions/can';
import { adminColors, adminSpacing } from '../../theme';
import { ApproveSheet, CounterSheet, RejectSheet } from './ListingActionSheets';
import { ZoneDestinationText } from './ListingDestination';
import { ListingQueueCard } from './ListingQueueCard';
import {
  approvedToast,
  counterSentToast,
  gradeLabel,
  listingErrorHint,
  listingErrorNeedsRefresh,
  listingErrorText,
  rejectedToast,
  viewLabel,
} from './listingsLabels';
import {
  approvalTerms,
  approveBodyFor,
  approveDestinationMode,
  countByGrade,
  filterByGrade,
  GRADE_TABS,
  listingAccess,
  listingDetailLines,
  listingStatusTone,
  LISTING_VIEWS,
  needsApproveConfirm,
  VIEW_STATUS,
  type GradeTab,
  type ListingView,
} from './listingsLogic';
import { styles } from './listingsStyles';

/** How close to the bottom (px) a scroll must get before the next page loads. Layout only. */
const LOAD_MORE_EDGE = adminSpacing.modalGap * 2;

/** One listing the host opened (ListingsFlow reads it with useAdminListing). */
export interface FocusedListing {
  row: ListingQueueRow | undefined;
  /** The listing as sent, for the details panel under the card. */
  dto?: AdminListingDto | undefined;
  isLoading: boolean;
  /** A pull-to-refresh reload in flight. */
  isRefreshing?: boolean | undefined;
  error: unknown;
  refresh: () => void;
}

export interface ListingApprovalQueueScreenProps {
  can: Can;
  onBack: () => void;
  warehouseId?: string | undefined;
  showToast: (toast: ToastData) => void;
  /** The view to open on. Default: awaiting review. */
  initialView?: ListingView | undefined;
  /** Show only this listing (no view or grade tabs). */
  focus?: FocusedListing | undefined;
}

type Sheet = { kind: 'reject' | 'counter' | 'approve'; row: ListingQueueRow } | null;

export function ListingApprovalQueueScreen({ can, onBack, warehouseId, showToast, initialView, focus }: ListingApprovalQueueScreenProps) {
  const access = listingAccess(can);
  const focused = focus !== undefined;
  const [view, setView] = useState<ListingView>(initialView ?? 'pending');
  const [grade, setGrade] = useState<GradeTab>('ALL');
  const [sheet, setSheet] = useState<Sheet>(null);

  const list = useListingQueue(warehouseId, { enabled: access.view && !focused, status: VIEW_STATUS[view] });
  const approve = useApproveListing({ enabled: access.approve });
  const reject = useRejectListing({ enabled: access.reject });
  const counter = useSendCounterOffer({ enabled: access.counter });
  const busy = approve.isPending || reject.isPending || counter.isPending;

  const mode = approveDestinationMode(can, warehouseId);
  const needsPicker = mode === 'picker' && access.approve;
  const warehouses = useWarehouseOptions({ enabled: needsPicker });
  const [pickedWarehouse, setPickedWarehouse] = useState<string | undefined>(undefined);
  const destination = approveBodyFor(mode, warehouseId ?? pickedWarehouse);
  const destinationText = (row: ListingQueueRow, testID?: string) =>
    mode === 'zone' ? <ZoneDestinationText can={can} zoneId={row.zoneId} testID={testID} /> : null;

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (sheet !== null) setSheet(null);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [sheet, onBack]);

  // A refusal that means the listing changed on the server (BR-29 routed to
  // another admin, out of zone / gone, already decided) re-reads what is shown.
  const refreshShown = focused ? focus.refresh : list.refresh;
  const refreshRef = useRef(refreshShown);
  refreshRef.current = refreshShown;
  useEffect(() => {
    if ([approve.error, reject.error, counter.error].some(listingErrorNeedsRefresh)) refreshRef.current();
  }, [approve.error, reject.error, counter.error]);

  const rows: ListingQueueRow[] = !access.view
    ? []
    : focused
      ? focus.row === undefined
        ? []
        : [focus.row]
      : filterByGrade(list.items, grade);

  const counts = countByGrade(list.items);
  const refreshing = focused ? focus.isRefreshing === true : list.isRefreshing;

  const sendApprove = (row: ListingQueueRow) => {
    if (destination === null) return;
    approve.run(row.id, destination, () => {
      approve.finish();
      setSheet(null);
      showToast(approvedToast(row.cropName));
    });
  };

  const onApprove = (row: ListingQueueRow) => {
    if (destination === null || busy) return;
    if (needsApproveConfirm(row)) {
      approve.finish();
      setSheet({ kind: 'approve', row });
    } else {
      sendApprove(row);
    }
  };

  const openSheet = (next: Exclude<Sheet, null>) => {
    if (busy) return;
    (next.kind === 'reject' ? reject : counter).finish();
    setSheet(next);
  };

  const closeSheet = () => {
    if (sheet?.kind === 'reject') reject.finish();
    if (sheet?.kind === 'counter') counter.finish();
    if (sheet?.kind === 'approve') approve.finish();
    setSheet(null);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (focused) return;
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (list.hasMore && layoutMeasurement.height + contentOffset.y >= contentSize.height - LOAD_MORE_EDGE) list.loadMore();
  };

  // Shown in the sheet instead while the approve confirmation is open.
  const approveError = sheet?.kind === 'approve' ? null : listingErrorText(approve.error);
  const approveHint = listingErrorHint(approve.error);

  const subtitle = focused
    ? t('listingsAdmin.subtitle.single')
    : view === 'countered'
      ? t('listingsAdmin.subtitle.countered', { count: rows.length })
      : rows.length === 1
        ? t('listingsAdmin.subtitle.one')
        : t('listingsAdmin.subtitle.other', { count: rows.length });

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
          <Icon name="chevron_right" size={20} color={adminColors.ink} style={styles.backIcon} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onScroll={onScroll}
        scrollEventThrottle={200}
        refreshControl={
          access.view ? (
            <RefreshControl refreshing={refreshing} onRefresh={refreshShown} colors={[adminColors.brand]} tintColor={adminColors.brand} />
          ) : undefined
        }
        testID="listingsAdmin.scroll"
      >
        <Text style={styles.title}>{t('listingsAdmin.title')}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>

        {focused ? null : (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContainer} style={styles.tabsScroll}>
              {LISTING_VIEWS.map((v) => {
                const isActive = view === v;
                return (
                  <TouchableOpacity
                    key={v}
                    onPress={() => setView(v)}
                    style={[styles.tab, isActive && styles.tabActive]}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    testID={`listingsAdmin.view.${v}`}
                  >
                    <Text style={[styles.tabText, isActive && styles.tabTextActive]}>{viewLabel(v)}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContainer} style={styles.tabsScroll}>
              {GRADE_TABS.map((tab) => {
                const isActive = grade === tab;
                return (
                  <TouchableOpacity
                    key={tab}
                    onPress={() => setGrade(tab)}
                    style={[styles.tab, styles.gradeTab, isActive && styles.tabActive]}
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
          </>
        )}

        {needsPicker ? (
          <View testID="listingsAdmin.deliverTo">
            <Text style={styles.deliverToLabel}>{t('listingsAdmin.deliverTo')}</Text>
            {warehouses.options.length === 0 ? (
              <Text style={styles.deliverToHint}>
                {warehouses.isLoading ? t('listingsAdmin.deliverToLoading') : t('listingsAdmin.deliverToNone')}
              </Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContainer} style={styles.tabsScroll}>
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
          <View style={styles.errorBanner} testID="listingsAdmin.actionError">
            <Text style={styles.errorText}>{approveError}</Text>
            {approveHint === null ? null : <Text style={styles.errorText}>{approveHint}</Text>}
          </View>
        )}

        <QueueBody
          viewAllowed={access.view}
          isLoading={focused ? focus.isLoading : list.isLoading}
          error={focused ? focus.error : list.error}
          isEmpty={rows.length === 0}
          emptyText={view === 'countered' && !focused ? t('listingsAdmin.state.emptyCountered') : t('listingsAdmin.state.empty')}
          onRetry={refreshShown}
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
                destination={destinationText(row, `listingsAdmin.destination.${row.id}`)}
              />
            ))}
          </View>
          {focused && focus.dto !== undefined ? <ListingDetailLines dto={focus.dto} /> : null}
        </QueueBody>

        <View style={styles.bottomSpacer} />
      </ScrollView>

      {sheet?.kind === 'approve' ? (
        <ApproveSheet
          row={sheet.row}
          terms={approvalTerms(sheet.row, new Date())}
          destination={destinationText(sheet.row)}
          isPending={approve.isPending}
          errorText={listingErrorText(approve.error)}
          errorHint={approveHint}
          onCancel={closeSheet}
          onConfirm={() => sendApprove(sheet.row)}
        />
      ) : null}

      {sheet?.kind === 'reject' ? (
        <RejectSheet
          row={sheet.row}
          isPending={reject.isPending}
          errorText={listingErrorText(reject.error)}
          errorHint={listingErrorHint(reject.error)}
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
          errorText={listingErrorText(counter.error)}
          errorHint={listingErrorHint(counter.error)}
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
  emptyText: string;
  onRetry: () => void;
  children: React.ReactNode;
}

function QueueBody({ viewAllowed, isLoading, error, isEmpty, emptyText, onRetry, children }: QueueBodyProps) {
  if (!viewAllowed) return <StateBox text={t('listingsAdmin.state.noAccess')} />;
  if (isLoading) return <StateBox text={t('listingsAdmin.state.loading')} />;
  if (error !== null && error !== undefined && isEmpty) {
    return (
      <TouchableOpacity onPress={onRetry} activeOpacity={0.7} accessibilityRole="button" testID="listingsAdmin.state.retry">
        <StateBox text={t(adminErrorKey(error))} detail={listingErrorHint(error)} hint={t('listingsAdmin.state.retry')} />
      </TouchableOpacity>
    );
  }
  if (isEmpty) return <StateBox text={emptyText} />;
  return <>{children}</>;
}

/** The single-listing view's extra lines: what the queue card does not show. A value the API did not send is the dash. */
function ListingDetailLines({ dto }: { dto: AdminListingDto }) {
  const tone = listingStatusTone(dto.status);
  return (
    <View style={styles.detailBox} testID="listingsAdmin.detail.lines">
      <Text style={styles.detailHeading} accessibilityRole="header">
        {t('listingsAdmin.detail.title')}
      </Text>
      <Text style={styles.detailReference} testID="listingsAdmin.detail.reference">
        {dto.listingNumber ?? t('listingsAdmin.noValue')}
      </Text>
      {listingDetailLines(dto, new Date()).map((line) => (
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

function StateBox({ text, detail, hint }: { text: string; detail?: string | null; hint?: string }) {
  return (
    <View style={styles.stateBox}>
      <Text style={styles.stateText}>{text}</Text>
      {detail === null || detail === undefined ? null : <Text style={styles.stateText}>{detail}</Text>}
      {hint === undefined ? null : <Text style={styles.stateRetry}>{hint}</Text>}
    </View>
  );
}
