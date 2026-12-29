/**
 * Receiving History Detail (FINAL_LIST #91), shared by the Main and Sub
 * warehouse admins.
 *
 * One receipt-detail design: this screen absorbed
 * SubWarehouseGoodsReceiptDetailScreen and the wizard's inline receipt detail.
 * Live since integration phase 4: one goods receipt (GET
 * /admin/goods-receipts/{id}) with its order's quantity, fetched by
 * ReceivingFlow. Sections the API cannot fill are gone: who received it (the
 * API sends a user uuid only), the per-row QC results (no read endpoint for a
 * recorded check), the supplier and free notes.
 *
 * Grades (design M2-12B): the receipt row carries the purchase order's grade,
 * shown as the "Listed grade"; the grade the quality check assigned (BR-106)
 * is the batch's, read from GET /admin/batches/{id} when the receipt names a
 * batch and the admin holds inventory.batch.view. No batch, no assigned grade:
 * the listed one is never shown in its place.
 *
 * The Timeline tile opens the Receipt Activity view (design M2-12C, `view =
 * 'activity'`, its own route): what the receipt carries (received time, GRN,
 * current status, the batch it was stocked as). No quality-check times: the
 * API keeps none on a receipt, so none are shown (never sample times).
 *
 * Shortfall (BR-321): when the server recorded one on the receipt, its size,
 * reason and note are shown under the quantity summary; a receipt with none
 * (or one recorded before BR-321) shows nothing.
 *
 * Read-only: nothing here mutates, except the choice after a refused price
 * (BR-335.13), which the host passes in as `priceChoice`. "Take Action" on a receipt awaiting its
 * quality check hands control to the host, which resumes the wizard on it.
 *
 * Scope: another warehouse's receipt is a 404 from the server, shown as "not
 * found", never as a forbidden state (CLAUDE.md 2.1: no existence leak).
 * Gate: inventory.batch.view or inventory.goods_receipt.record to view;
 * the View Batch tile needs inventory.batch.view and a batch id.
 *
 * This is also the design's Receipt Preview (M2-12A), without its printable
 * GRN (no print endpoint). Its "Assign Batch" is "View Batch" here: BR-106
 * creates the batch inside the quality check, so there is nothing to assign
 * afterwards; the tile opens the batch the receipt names (GoodsReceipt
 * batchId / batchCode) and is hidden when it names none.
 */
import React from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { t } from '../../../i18n';
import { formatKg } from '../../../money/quantity';
import type { Grade } from '../../../api/inventory';
import { formatAdminDate } from '../../../utils/datetime';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../../theme';
import { AdminErrorState, AdminLoadingState } from '../shared/AsyncStates';
import { SHORTFALL_REASON_LABEL } from './mappers';
import { ClipboardChecklistIcon, PermissionNote, RECEIVING_CODES, receiptTone } from './ReceivingParts';
import { receiptActivityOf, receiptGradesOf } from './receivingViews';
import type { ReceivingLiveStateProps, ReceivingRecord, WarehouseScreenBaseProps } from './types';

function ArrowBackIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function TimelineIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M23 6l-9.5 9.5-5-5L1 18"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M17 6h6v6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function WarningCircleIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="10" stroke={color} strokeWidth="2" />
      <Path d="M12 8v4M12 16h.01" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

function QrCodeIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="3" width="7" height="7" rx="1.5" stroke={color} strokeWidth="2" />
      <Rect x="14" y="3" width="7" height="7" rx="1.5" stroke={color} strokeWidth="2" />
      <Rect x="3" y="14" width="7" height="7" rx="1.5" stroke={color} strokeWidth="2" />
      <Path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h3M18 14h3" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function TruckIcon({ size = 22, color = adminColors.brand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="1" y="3" width="15" height="13" rx="2" stroke={color} strokeWidth="2" />
      <Path d="M16 8h4l3 3v5h-7V8z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx="5.5" cy="18.5" r="2.5" stroke={color} strokeWidth="2" />
      <Circle cx="18.5" cy="18.5" r="2.5" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

export interface ReceivingHistoryDetailScreenProps extends WarehouseScreenBaseProps, ReceivingLiveStateProps {
  /** The receipt, once loaded. */
  record?: ReceivingRecord | undefined;
  /** The batch the receipt was stocked as, once loaded (its grade is the assigned grade, BR-106). */
  batch?: { grade: Grade } | undefined;
  /** main: the receipt detail; activity: the Receipt Activity view (M2-12C). */
  view?: 'main' | 'activity' | undefined;
  onNavigateTimeline?: (() => void) | undefined;
  onNavigateDiscrepancy?: (() => void) | undefined;
  onNavigateBatch?: ((batchId: string) => void) | undefined;
  onNavigateShipment?: (() => void) | undefined;
  /** Resume the quality check of a receipt awaiting it (the host opens the wizard). Not a mutation. */
  onTakeAction?: (() => void) | undefined;
  /** BR-335.13: the choice after a refused price (RefusedPriceCard); the host owns its writes. */
  priceChoice?: React.ReactNode;
  /** Label of the bottom return button. */
  backLabel?: string | undefined;
}

function kg(value: number | null): string {
  return value === null ? t('inventory.noValue') : formatKg(value);
}

export function ReceivingHistoryDetailScreen({
  can,
  onBack,
  record: rec,
  batch,
  view = 'main',
  isLoading = false,
  error,
  onRetry,
  onRefresh,
  isRefreshing = false,
  onNavigateTimeline,
  onNavigateDiscrepancy,
  onNavigateBatch,
  onNavigateShipment,
  onTakeAction,
  priceChoice,
  backLabel = t('receiving.receipt.back'),
}: ReceivingHistoryDetailScreenProps) {
  const canView = can(RECEIVING_CODES.batchView) || can(RECEIVING_CODES.receiptRecord);
  const canViewBatch = can(RECEIVING_CODES.batchView);

  const header = (
    <View style={styles.header}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={onBack} activeOpacity={0.7} style={styles.backBtn} accessibilityLabel={t('receiving.receipt.backA11y')}>
          <ArrowBackIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t(view === 'activity' ? 'receiving.activity.receiptTitle' : 'receiving.receipt.title')}</Text>
      </View>
    </View>
  );

  if (!canView || rec === undefined) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        {header}
        <View style={[styles.container, styles.contentPad]}>
          {!canView ? (
            <PermissionNote message={t('receiving.receipt.noPermission')} />
          ) : isLoading ? (
            <AdminLoadingState />
          ) : (
            <AdminErrorState error={error} onRetry={onRetry} />
          )}
        </View>
      </SafeAreaView>
    );
  }

  const tone = adminColors[receiptTone(rec.result)];
  const grades = receiptGradesOf(rec, batch);

  if (view === 'activity') {
    const now = new Date();
    return (
      <SafeAreaView style={styles.safeArea}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        {header}
        <ScrollView
          style={styles.container}
          contentContainerStyle={styles.contentPad}
          showsVerticalScrollIndicator={false}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
            ) : undefined
          }
        >
          <Text style={styles.sectionHeader}>{rec.receiptId}</Text>
          <View style={styles.listCard}>
            {/* The batch row follows the detail's own gate (inventory.batch.view). */}
            {receiptActivityOf(rec)
              .filter((event) => event.key !== 'batch' || canViewBatch)
              .map((event, index, all) => (
              <View key={event.key} style={[styles.listRow, index === all.length - 1 && styles.listRowLast]}>
                <View style={styles.activityText}>
                  <Text style={styles.activityTitle}>{event.title}</Text>
                  {event.detail !== undefined ? <Text style={styles.listLabel}>{event.detail}</Text> : null}
                </View>
                {event.at !== undefined ? <Text style={styles.listLabel}>{formatAdminDate(event.at, now)}</Text> : null}
              </View>
            ))}
          </View>
          <Text style={styles.notesText}>{t('receiving.activity.noQcTimes')}</Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const varianceGrams = rec.receivedGrams !== null && rec.expectedGrams !== null ? rec.receivedGrams - rec.expectedGrams : null;
  // A display percentage from whole grams; never fed back into a weight.
  const variancePct =
    varianceGrams !== null && rec.expectedGrams !== null && rec.expectedGrams > 0
      ? Math.round((Math.abs(varianceGrams) * 100) / rec.expectedGrams)
      : 0;
  const batchId = rec.batchId;
  const tiles = [
    { key: 'timeline', label: t('receiving.receipt.timeline'), icon: <TimelineIcon size={24} />, onPress: onNavigateTimeline },
    { key: 'discrepancy', label: t('receiving.receipt.discrepancy'), icon: <WarningCircleIcon size={24} />, onPress: onNavigateDiscrepancy },
    {
      key: 'batch',
      label: t('receiving.batch.view'),
      icon: <QrCodeIcon size={24} />,
      onPress: canViewBatch && batchId !== undefined && onNavigateBatch ? () => onNavigateBatch(batchId) : undefined,
    },
    { key: 'shipment', label: t('receiving.receipt.shipmentLink'), icon: <TruckIcon size={24} />, onPress: onNavigateShipment },
  ].filter(tile => tile.onPress !== undefined);
  const showTakeAction =
    onTakeAction !== undefined &&
    rec.result === 'Awaiting QC' &&
    can(RECEIVING_CODES.receiptRecord) &&
    can(RECEIVING_CODES.qualityCheck);

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
      {header}

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.contentPad}
        showsVerticalScrollIndicator={false}
        refreshControl={
          onRefresh ? (
            <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} colors={[adminColors.brand]} tintColor={adminColors.brand} />
          ) : undefined
        }
      >
        {/* ─── Receipt History Detail Card ─── */}
        <View style={styles.detailCard}>
          <Text style={styles.cardHeading}>{t('receiving.receipt.heading')}</Text>

          <View style={styles.infoGrid}>
            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.receipt.receiptId')}</Text>
                <Text style={styles.gridValBold}>{rec.receiptId}</Text>
              </View>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.receipt.shipmentId')}</Text>
                <Text style={styles.gridValBold}>{rec.shipmentId === '' ? t('inventory.noValue') : rec.shipmentId}</Text>
              </View>
            </View>

            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.receipt.warehouse')}</Text>
                <Text style={styles.gridValBold}>{rec.warehouseName === '' ? t('inventory.noValue') : rec.warehouseName}</Text>
              </View>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.receipt.result')}</Text>
                <View style={[styles.resultPill, { backgroundColor: tone.bg }]}>
                  <Text style={[styles.resultPillText, { color: tone.text }]}>{rec.resultLabel}</Text>
                </View>
              </View>
            </View>

            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.detail.vehicle')}</Text>
                <Text style={styles.gridValBold}>{rec.vehicleNumber ?? t('inventory.noValue')}</Text>
              </View>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.receipt.date')}</Text>
                <Text style={styles.gridValBold}>{rec.date}</Text>
              </View>
            </View>

            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <Text style={styles.gridLabel}>{t('receiving.receipt.listedGrade')}</Text>
                <Text style={styles.gridValBold}>{grades.listed === '' ? t('inventory.noValue') : grades.listed}</Text>
              </View>
              {grades.assigned !== undefined ? (
                <View style={styles.gridCol}>
                  <Text style={styles.gridLabel}>{t('receiving.receipt.assignedGrade')}</Text>
                  <Text style={styles.gridValBold}>{grades.assigned}</Text>
                </View>
              ) : null}
            </View>
          </View>

          {/* Product & Quantity Sub-strip */}
          <View style={styles.productStrip}>
            <View>
              <Text style={styles.stripLabel}>{t('receiving.receipt.productReceived')}</Text>
              <Text style={styles.stripVal}>{rec.product}</Text>
            </View>
            <View style={styles.stripRight}>
              <Text style={styles.stripLabel}>{t('receiving.receipt.acceptedOfExpected')}</Text>
              <Text style={[styles.stripVal, { color: adminColors.brand }]}>
                {kg(rec.acceptedGrams)} / {kg(rec.expectedGrams)}
              </Text>
            </View>
          </View>
        </View>

        {priceChoice}

        {/* ─── Action Navigation Tiles (only those the host wires) ─── */}
        {tiles.length > 0 && (
          <View style={styles.tilesGrid}>
            {tiles.map(tile => (
              <TouchableOpacity key={tile.key} style={styles.actionTile} onPress={tile.onPress} activeOpacity={0.75}>
                {tile.icon}
                <Text style={styles.tileLabel}>{tile.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* ─── Quantity summary ─── */}
        <Text style={styles.sectionHeader}>{t('receiving.receipt.quantitySummary')}</Text>
        <View style={styles.listCard}>
          <View style={styles.listRow}>
            <Text style={styles.listLabel}>{t('receiving.receipt.expected')}</Text>
            <Text style={styles.listValue}>{kg(rec.expectedGrams)}</Text>
          </View>
          <View style={styles.listRow}>
            <Text style={styles.listLabel}>{t('receiving.receipt.received')}</Text>
            <Text style={styles.listValue}>{kg(rec.receivedGrams)}</Text>
          </View>
          {varianceGrams !== null && varianceGrams !== 0 && (
            <View style={styles.listRow}>
              <Text style={styles.listLabel}>{t('receiving.receipt.variance')}</Text>
              <Text style={[styles.listValue, { color: adminColors.danger.text }]}>
                {kg(Math.abs(varianceGrams))} ({variancePct}%)
              </Text>
            </View>
          )}
          <View style={styles.listRow}>
            <Text style={styles.listLabel}>{t('receiving.receipt.accepted')}</Text>
            <Text style={[styles.listValue, { color: adminColors.success.text }]}>{kg(rec.acceptedGrams)}</Text>
          </View>
          <View style={[styles.listRow, styles.listRowLast]}>
            <Text style={styles.listLabel}>{t('receiving.receipt.rejected')}</Text>
            <Text style={[styles.listValue, (rec.rejectedGrams ?? 0) > 0 && { color: adminColors.danger.text }]}>
              {kg(rec.rejectedGrams)}
              {rec.rejectionReason ? ` · ${rec.rejectionReason}` : ''}
            </Text>
          </View>
        </View>

        {/* ─── Shortfall (BR-321): only when the server recorded one ─── */}
        {rec.shortfallGrams !== null && (
          <>
            <Text style={styles.sectionHeader}>{t('receiving.shortfall.history.title')}</Text>
            <View style={styles.listCard}>
              <View style={[styles.listRow, rec.shortfallNote === undefined && styles.listRowLast]}>
                <Text style={[styles.listValue, { color: adminColors.danger.text }]}>
                  {rec.shortfallReason === undefined
                    ? t('receiving.shortfall.history.lineNoReason', { qty: kg(rec.shortfallGrams) })
                    : t('receiving.shortfall.history.line', {
                        qty: kg(rec.shortfallGrams),
                        reason: t(SHORTFALL_REASON_LABEL[rec.shortfallReason]),
                      })}
                </Text>
              </View>
              {rec.shortfallNote !== undefined && (
                <View style={[styles.listRow, styles.listRowLast]}>
                  <Text style={styles.listLabel}>{t('receiving.shortfall.history.note')}</Text>
                  <Text style={styles.listValue}>{rec.shortfallNote}</Text>
                </View>
              )}
            </View>
          </>
        )}

        {/* ─── Batch (internal traceability only, BR-16) ─── */}
        {batchId !== undefined && canViewBatch && (
          <>
            <Text style={styles.sectionHeader}>{t('receiving.receipt.info')}</Text>
            <View style={styles.listCard}>
              <View style={[styles.listRow, styles.listRowLast]}>
                <Text style={styles.listLabel}>{t('receiving.batch.label')}</Text>
                <Text style={styles.listValue}>{rec.batchCode ?? batchId}</Text>
              </View>
            </View>
          </>
        )}

        {showTakeAction && (
          <TouchableOpacity style={styles.primaryBtn} onPress={onTakeAction} activeOpacity={0.8}>
            <ClipboardChecklistIcon color={adminColors.onBrand} size={18} />
            <Text style={styles.primaryBtnText}>{t('receiving.receipt.takeAction')}</Text>
          </TouchableOpacity>
        )}

        {/* Bottom Return Action */}
        <TouchableOpacity style={styles.returnBtn} onPress={onBack} activeOpacity={0.8}>
          <Text style={styles.returnBtnText}>{backLabel}</Text>
        </TouchableOpacity>

        <View style={{ height: 36 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: adminColors.brand,
  },
  header: {
    backgroundColor: adminColors.brand,
    paddingTop: adminSpacing.sm,
    paddingBottom: adminSpacing.lg,
    paddingHorizontal: adminSpacing.lg,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    padding: adminSpacing.xs,
    marginRight: 2,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  container: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  contentPad: {
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.lg,
    paddingBottom: adminSpacing.xl,
  },
  detailCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
    marginBottom: adminSpacing.lg,
    ...adminShadow.sm,
  },
  cardHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginBottom: 14,
  },
  infoGrid: {
    gap: 14,
  },
  gridRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  gridCol: {
    flex: 1,
  },
  gridLabel: {
    ...adminType.rowMeta,
    fontWeight: '600',
    color: adminColors.muted,
    marginBottom: 3,
  },
  gridValBold: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  resultPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 3,
    borderRadius: adminRadius.full,
  },
  resultPillText: {
    ...adminType.caption,
  },
  productStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: adminColors.canvas,
    borderRadius: adminRadius.sm,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: 10,
    marginTop: 14,
  },
  stripRight: {
    alignItems: 'flex-end',
  },
  stripLabel: {
    ...adminType.rowMeta,
    fontWeight: '700',
    color: adminColors.muted,
  },
  stripVal: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    marginTop: 2,
  },
  tilesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.md,
    marginBottom: adminSpacing.lg,
  },
  actionTile: {
    width: '48%',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: 22,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  tileLabel: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    marginTop: adminSpacing.sm,
  },
  sectionHeader: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginBottom: adminSpacing.sm,
    marginTop: adminSpacing.xs,
  },
  listCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.lg,
    paddingVertical: adminSpacing.xs,
    marginBottom: adminSpacing.lg,
  },
  listRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
  },
  listRowLast: {
    borderBottomWidth: 0,
  },
  listLabel: {
    ...adminType.body,
    color: adminColors.muted,
  },
  listValue: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    flexShrink: 1,
    textAlign: 'right',
  },
  timelineCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.lg,
    marginBottom: adminSpacing.lg,
  },
  timelineRow: {
    flexDirection: 'row',
  },
  timelineLineCol: {
    alignItems: 'center',
    width: 28,
  },
  timelineDotOuter: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: adminColors.success.text,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineDotInner: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: adminColors.success.text,
  },
  timelineConnectorLine: {
    width: 2,
    flex: 1,
    backgroundColor: adminColors.border,
    minHeight: 28,
  },
  timelineContentCol: {
    flex: 1,
    paddingLeft: 10,
    paddingBottom: adminSpacing.lg,
  },
  timelineEventTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  timelineEventTime: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 2,
  },
  activityText: { flex: 1, paddingRight: adminSpacing.sm },
  activityTitle: { ...adminType.body, fontWeight: '700', color: adminColors.ink },
  notesText: {
    ...adminType.body,
    color: adminColors.muted,
    paddingVertical: adminSpacing.sm,
  },
  primaryBtn: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.md,
  },
  primaryBtnText: {
    ...adminType.sectionHead,
    color: adminColors.onBrand,
  },
  returnBtn: {
    backgroundColor: adminColors.card,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  returnBtnText: {
    ...adminType.body,
    fontWeight: '800',
    color: adminColors.brand,
  },
});
