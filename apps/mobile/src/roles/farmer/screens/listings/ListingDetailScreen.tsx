import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView, EmptyState, ErrorState, Skeleton } from '@tohfa/mobile-ui';
import Svg, { Path, Circle, Line } from 'react-native-svg';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, typography } from '../../theme';
import {
  effectivePricePerKg,
  effectiveQuantityKg,
  getListing,
  lineTotal,
  type FarmerDelivery,
  type Listing,
  type ListingDetail,
} from '../../api/listings';
import {
  dateTimeLabel,
  fullDateLabel,
  gradeLabel,
  kgLabel,
  moneyOrDash,
  pricePerKgLabel,
  rejectionReasonLabel,
  statusLabel,
} from './listingFormat';

// Custom Icons
const ChevronLeft = () => (
  <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
    <Path d="M15 18L9 12L15 6" stroke={colors.brandGreen} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const PaidIcon = () => (
  <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="10" fill={P.weatherCloudWhite} opacity={0.2} />
    <Path d="M12 6V18M9 9H13.5C14.8807 9 16 10.1193 16 11.5C16 12.8807 14.8807 14 13.5 14H9V9Z" stroke={P.weatherCloudWhite} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <Path d="M9 14H15" stroke={P.weatherCloudWhite} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
);

const TimelineCheck = () => (
  <View style={styles.timelineIconBox}>
    <Svg width={12} height={12} viewBox="0 0 24 24" fill="none">
      <Path d="M5 13L9 17L19 7" stroke={P.weatherCloudWhite} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  </View>
);

const RemarksIcon = () => (
  <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
    <Path d="M21 15C21 15.5304 20.7893 16.0391 20.4142 16.4142C20.0391 16.7893 19.5304 17 19 17H7L3 21V5C3 4.46957 3.21071 3.96086 3.58579 3.58579C3.96086 3.21071 4.46957 3 5 3H19C19.5304 3 20.0391 3.21071 20.4142 3.58579C20.7893 3.96086 21 4.46957 21 5V15Z" stroke={P.grey600} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <Line x1="7" y1="8" x2="17" y2="8" stroke={P.grey600} strokeWidth="2" strokeLinecap="round" />
    <Line x1="7" y1="12" x2="13" y2="12" stroke={P.grey600} strokeWidth="2" strokeLinecap="round" />
  </Svg>
);

interface ListingDetailScreenProps {
  /**
   * The row the farmer tapped, drawn at once; `GET /listings/{id}` then replaces
   * it with the current listing and its delivery (BR-335).
   */
  listing?: Listing | null | undefined;
  onBack?: () => void;
}

// ─────────────────────────────────────────────
// Left out of the approved design because no field or endpoint backs them
// (not faked):
//   - "Zone": a listing carries no zone;
//   - timeline "Reviewed · grade confirmed" and "Paid · to bank" steps, and
//     dates on any step after "Submitted": the Listing schema has no review,
//     approval or payout timestamps (the server sends approvedAt/rejectedAt,
//     but they are not in docs/openapi.yaml);
//   - "TOHFA commission (10%)" and "Net payout": the commission rate is a
//     business threshold with no farmer-readable config, and its own footer
//     said it was a placeholder.
// ─────────────────────────────────────────────

/** Statuses that are a step after "Submitted" on the timeline. */
const LATER_TIMELINE_STATUSES = new Set(['COUNTER_OFFERED', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'EXPIRED', 'FULFILLED']);

/** Statuses only reached after both sides agreed, so the delivery is worth a loading box or an error. */
const AGREED_STATUSES = new Set(['ACCEPTED', 'FULFILLED']);

type DetailState = { kind: 'loading' } | { kind: 'error'; error: unknown } | { kind: 'ready'; detail: ListingDetail };

/** BR-335: the token while it can be used, then what the warehouse received, passed and rejected. */
function DeliveryCard({ delivery }: { delivery: FarmerDelivery }): React.JSX.Element {
  const awaiting = delivery.status === 'AWAITING_DELIVERY';
  const rows: { key: string; label: string; value: string }[] = [];
  if (awaiting && delivery.token !== null) {
    rows.push({ key: 'token', label: t('farmer.listings.detail.delivery.token'), value: delivery.token });
  }
  if (awaiting) {
    rows.push({ key: 'until', label: t('farmer.listings.detail.delivery.bringBefore'), value: dateTimeLabel(delivery.expiresAt) });
  }
  rows.push({ key: 'warehouse', label: t('farmer.listings.detail.delivery.warehouse'), value: delivery.warehouseName });
  if (delivery.receivedQtyKg !== null) {
    rows.push({ key: 'received', label: t('farmer.listings.detail.delivery.received'), value: kgLabel(delivery.receivedQtyKg) });
  }
  if (delivery.shortfallQtyKg !== null && Number(delivery.shortfallQtyKg) > 0) {
    rows.push({ key: 'short', label: t('farmer.listings.detail.delivery.short'), value: kgLabel(delivery.shortfallQtyKg) });
  }
  const returned = delivery.status === 'RETURNED';
  if (delivery.status === 'CHECKED' || returned) {
    if (delivery.passedQtyKg !== null) {
      rows.push({ key: 'passed', label: t('farmer.listings.detail.delivery.passed'), value: kgLabel(delivery.passedQtyKg) });
    }
    if (delivery.rejectedQtyKg !== null) {
      rows.push({ key: 'rejected', label: t('farmer.listings.detail.delivery.rejected'), value: kgLabel(delivery.rejectedQtyKg) });
    }
    if (delivery.rejectionReasonCode !== null) {
      rows.push({
        key: 'reason',
        label: t('farmer.listings.detail.delivery.reasonLabel'),
        value: rejectionReasonLabel(delivery.rejectionReasonCode),
      });
    }
  }
  if (returned && delivery.returnReasonCode !== null) {
    rows.push({
      key: 'returnReason',
      label: t('farmer.listings.detail.delivery.returnReason'),
      value: rejectionReasonLabel(delivery.returnReasonCode),
    });
  }
  const note = awaiting
    ? t('farmer.listings.detail.delivery.bringNote', { warehouse: delivery.warehouseName })
    : delivery.status === 'EXPIRED'
      ? t('farmer.listings.detail.delivery.expired')
      : delivery.status === 'DELIVERED'
        ? t('farmer.listings.detail.delivery.waitingCheck')
        : returned
          ? t('farmer.listings.detail.delivery.returnedNote')
          : null;

  return (
    <>
      <Text style={styles.sectionTitle}>{t('farmer.listings.detail.delivery.title')}</Text>
      <View style={styles.detailsCard}>
        {rows.map((row, index) => (
          <React.Fragment key={row.key}>
            {index > 0 ? <View style={styles.divider} /> : null}
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>{row.label}</Text>
              <Text style={row.key === 'token' ? styles.detailValueGreenLarge : [styles.detailValue, styles.detailValueWrap]}>
                {row.value}
              </Text>
            </View>
          </React.Fragment>
        ))}
        {note !== null ? <Text style={styles.remarksText}>{note}</Text> : null}
      </View>
    </>
  );
}

export function ListingDetailScreen({ listing: opened, onBack }: ListingDetailScreenProps): React.JSX.Element {
  const [state, setState] = useState<DetailState>({ kind: 'loading' });
  const controllerRef = useRef<AbortController | null>(null);
  const openedId = opened?.id;

  const load = useCallback(async () => {
    if (openedId === undefined) return;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setState({ kind: 'loading' });
    try {
      const detail = await getListing(openedId, controller.signal);
      if (!controller.signal.aborted) setState({ kind: 'ready', detail });
    } catch (error) {
      if (!controller.signal.aborted) setState({ kind: 'error', error });
    }
  }, [openedId]);

  useEffect(() => {
    void load();
    return () => controllerRef.current?.abort();
  }, [load]);

  const listing = state.kind === 'ready' ? state.detail : opened;
  const delivery = state.kind === 'ready' ? state.detail.delivery : null;
  const header = (
    <View style={styles.header}>
      <TouchableOpacity
        style={styles.backBtn}
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('farmer.common.back')}
      >
        <ChevronLeft />
      </TouchableOpacity>
      <View style={styles.headerTextCol}>
        <Text style={styles.headerTitle}>{t('farmer.listings.detail.title')}</Text>
        {listing ? <Text style={styles.headerSub}>{listing.cropName}</Text> : null}
      </View>
    </View>
  );

  if (!listing) {
    return (
      <SafeAreaView style={styles.container}>
        {header}
        <View style={styles.centerFill}>
          <EmptyState variant="screen" iconName="search" title={t('farmer.listings.detail.missing')} />
        </View>
      </SafeAreaView>
    );
  }

  const price = effectivePricePerKg(listing);
  // BR-335: after the check only the passed kilograms are bought, and none of goods given back.
  const returned = delivery?.status === 'RETURNED';
  const passedKg = returned ? '0' : delivery?.status === 'CHECKED' ? delivery.passedQtyKg : null;
  const quantity = effectiveQuantityKg(listing);
  const total = lineTotal(price, passedKg ?? quantity);
  const adminOffer = listing.activeCounterOffer?.offeredBy === 'ADMIN' ? listing.activeCounterOffer : null;
  // The delivery card already names the reason of a rejected or returned delivery.
  const rejection =
    listing.rejectionReason !== null && !returned && listing.rejectionReason !== delivery?.rejectionReasonCode
      ? rejectionReasonLabel(listing.rejectionReason)
      : null;
  const remarks = rejection ?? adminOffer?.message ?? null;
  const showLaterStep = LATER_TIMELINE_STATUSES.has(listing.status);

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      {header}

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        {/* Top Green Box */}
        <View style={styles.greenBox}>
          <View style={styles.greenBoxTopRow}>
            <View style={styles.paidBadge}>
              <PaidIcon />
              <Text style={styles.paidBadgeText}>
                {returned ? t('farmer.listings.detail.delivery.returned') : statusLabel(listing.status)}
              </Text>
            </View>
            <Text style={styles.listingId}>
              {t('farmer.listings.detail.listingNumber', { number: listing.listingNumber })}
            </Text>
          </View>
          <Text style={styles.totalValueLabel}>{t('farmer.listings.detail.totalLabel')}</Text>
          <Text style={styles.totalValueAmount}>{moneyOrDash(total)}</Text>
        </View>

        {/* Details Table */}
        <View style={styles.detailsCard}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>{t('farmer.listings.detail.grade')}</Text>
            <Text style={styles.detailValue}>{gradeLabel(listing.grade)}</Text>
          </View>
          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>{t('farmer.listings.detail.quantity')}</Text>
            <Text style={styles.detailValue}>{kgLabel(quantity)}</Text>
          </View>
          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>
              {listing.finalPricePerKg !== null
                ? t('farmer.listings.detail.agreedPrice')
                : t('farmer.listings.detail.askingPrice')}
            </Text>
            <Text style={styles.detailValue}>{pricePerKgLabel(price)}</Text>
          </View>
          <View style={styles.divider} />

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>{t('farmer.listings.detail.ceiling')}</Text>
            <Text style={styles.detailValueGreen}>{pricePerKgLabel(listing.ceilingPricePerKg)}</Text>
          </View>
        </View>

        {/* Delivery (BR-335): the token, then the result of the warehouse check */}
        {delivery !== null ? <DeliveryCard delivery={delivery} /> : null}
        {state.kind === 'loading' && AGREED_STATUSES.has(listing.status) ? (
          <View style={styles.deliveryState}>
            <Skeleton width="100%" height={84} borderRadius={16} />
          </View>
        ) : null}
        {state.kind === 'error' ? (
          <View style={styles.deliveryState}>
            <ErrorState
              error={state.error}
              message={t('farmer.listings.detail.delivery.loadError')}
              retryTitle={t('farmer.common.retry')}
              offlineMessage={t('farmer.common.offline')}
              onRetry={() => void load()}
            />
          </View>
        ) : null}

        {/* Timeline Section */}
        <Text style={styles.sectionTitle}>{t('farmer.listings.detail.timelineTitle')}</Text>

        <View style={styles.timelineCard}>
          {/* Timeline connecting line */}
          {showLaterStep ? <View style={styles.timelineLine} /> : null}

          <View style={[styles.timelineItem, showLaterStep ? null : { marginBottom: 0 }]}>
            <TimelineCheck />
            <View style={styles.timelineTextCol}>
              <Text style={styles.timelineTitle}>{t('farmer.listings.detail.submitted')}</Text>
              <Text style={styles.timelineSub}>{fullDateLabel(listing.createdAt)}</Text>
            </View>
          </View>

          {showLaterStep ? (
            <View style={[styles.timelineItem, { marginBottom: 0 }]}>
              <TimelineCheck />
              <View style={styles.timelineTextCol}>
                <Text style={styles.timelineTitle}>{statusLabel(listing.status)}</Text>
              </View>
            </View>
          ) : null}
        </View>

        {/* Admin Remarks Card: rejection reason, or the admin's counter-offer note */}
        {remarks !== null ? (
          <View style={styles.remarksCard}>
            <View style={styles.remarksHeader}>
              <RemarksIcon />
              <Text style={styles.remarksTitle}>{t('farmer.listings.detail.remarksTitle')}</Text>
            </View>
            <Text style={styles.remarksText}>{remarks}</Text>
          </View>
        ) : null}

        {/* Payment Section: only once a price is agreed */}
        {AGREED_STATUSES.has(listing.status) ? (
          <>
            <Text style={[styles.sectionTitle, { marginTop: 24 }]}>{t('farmer.listings.detail.paymentTitle')}</Text>

            <View style={styles.paymentCard}>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>{t('farmer.listings.detail.grossValue')}</Text>
                <Text style={styles.detailValue}>{moneyOrDash(total)}</Text>
              </View>
            </View>
          </>
        ) : null}

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: P.grey50,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    backgroundColor: P.weatherCloudWhite,
    borderBottomWidth: 1,
    borderBottomColor: P.grey100,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: P.grey300,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  headerTextCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: typography.title,
    fontWeight: '800',
    color: P.teal900,
  },
  headerSub: {
    fontSize: typography.body,
    color: P.grey600,
    marginTop: 2,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  greenBox: {
    backgroundColor: colors.brandGreen,
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
  },
  greenBoxTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  paidBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 6,
  },
  paidBadgeText: {
    color: P.weatherCloudWhite,
    fontSize: typography.body,
    fontWeight: '700',
  },
  listingId: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: typography.body,
    fontWeight: '600',
  },
  totalValueLabel: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: typography.caption,
    fontWeight: '800',
    marginBottom: 4,
  },
  totalValueAmount: {
    color: P.weatherCloudWhite,
    fontSize: typography.display,
    fontWeight: '800',
  },
  detailsCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: P.borderLight,
    marginBottom: 24,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
  },
  divider: {
    height: 1,
    backgroundColor: P.grey100,
  },
  detailLabel: {
    fontSize: typography.body,
    color: P.grey600,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: typography.body,
    color: P.grey900,
    fontWeight: '700',
  },
  detailValueWrap: {
    flex: 1,
    marginLeft: 16,
    textAlign: 'right',
  },
  deliveryState: {
    marginBottom: 24,
  },
  detailValueGreen: {
    fontSize: typography.body,
    color: colors.brandGreen,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '800',
    color: P.grey500,
    marginBottom: 12,
    marginLeft: 4,
  },
  timelineCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: P.borderLight,
    marginBottom: 16,
    position: 'relative',
  },
  timelineLine: {
    position: 'absolute',
    top: 36,
    bottom: 36,
    left: 31,
    width: 2,
    backgroundColor: colors.brandGreen,
  },
  timelineItem: {
    flexDirection: 'row',
    marginBottom: 24,
    position: 'relative',
    zIndex: 1,
  },
  timelineIconBox: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.brandGreen,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  timelineTextCol: {
    flex: 1,
    justifyContent: 'center',
  },
  timelineTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '800',
    color: P.grey900,
    marginBottom: 2,
  },
  timelineSub: {
    fontSize: typography.body,
    color: P.grey500,
  },
  remarksCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: P.borderLight,
  },
  remarksHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  remarksTitle: {
    fontSize: typography.body,
    fontWeight: '800',
    color: P.grey800,
  },
  remarksText: {
    fontSize: typography.body,
    color: P.greyDeep1,
    lineHeight: 22,
  },
  paymentCard: {
    backgroundColor: P.weatherCloudWhite,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: P.borderLight,
    marginBottom: 12,
  },
  detailValueRed: {
    fontSize: typography.body,
    color: P.red600,
    fontWeight: '700',
  },
  detailLabelBold: {
    fontSize: typography.body,
    color: P.grey900,
    fontWeight: '800',
  },
  detailValueGreenLarge: {
    fontSize: typography.title,
    color: colors.brandGreen,
    fontWeight: '800',
  },
  paymentFooter: {
    fontSize: typography.caption,
    color: P.grey500,
    textAlign: 'center',
    paddingHorizontal: 20,
  },
  centerFill: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
});
