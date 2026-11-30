import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView } from '@tohfa/mobile-ui';
import Svg, { Path } from 'react-native-svg';
import { t } from '../../i18n';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../../theme';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { usePurchaseOrderDetail } from '../../api/purchaseOrdersHooks';
import { formatAdminDay } from '../../utils/datetime';
import { AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { toDetailView } from '../purchase-orders/purchaseOrdersLogic';

function BackArrowWhiteIcon({ size = 22, color = adminColors.onBrand }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19l-7-7 7-7"
        stroke={color}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export interface PurchaseOrderReceiptScreenProps {
  orderId: string;
  onBack: () => void;
}

export function PurchaseOrderReceiptScreen({
  orderId,
  onBack,
}: PurchaseOrderReceiptScreenProps) {
  const { data, isLoading } = usePurchaseOrderDetail(undefined, orderId);
  const view = data ? toDetailView(data) : undefined;
  const receipt = data?.goodsReceipts?.[0];
  const poNumber = view?.poNumber ?? ADMIN_NO_VALUE;
  const agreedQty = view?.agreedQty ?? ADMIN_NO_VALUE;
  const purchaseStatus = data
    ? (data.status === 'RECEIVED' ? 'Closed' : data.status === 'PARTIALLY_RECEIVED' ? 'Receipt in progress' : 'Open')
    : ADMIN_NO_VALUE;
  const qualityChecks = [
    { id: '1', title: '1. Appearance', result: ADMIN_NO_VALUE, notes: ADMIN_NO_VALUE, evidence: ADMIN_NO_VALUE },
    { id: '2', title: '2. Size Uniformity', result: ADMIN_NO_VALUE, notes: ADMIN_NO_VALUE, evidence: ADMIN_NO_VALUE },
    { id: '3', title: '3. Moisture', result: ADMIN_NO_VALUE, notes: ADMIN_NO_VALUE, evidence: ADMIN_NO_VALUE },
    { id: '4', title: '4. Damage / Pest', result: ADMIN_NO_VALUE, notes: ADMIN_NO_VALUE, evidence: ADMIN_NO_VALUE },
    { id: '5', title: '5. Freshness', result: ADMIN_NO_VALUE, notes: ADMIN_NO_VALUE, evidence: ADMIN_NO_VALUE },
  ];

  if (isLoading) {
    return (
      <SafeAreaView style={styles.root}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />
        <View style={styles.headerBanner}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={onBack}
            activeOpacity={0.8}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Receipt</Text>
        </View>
        <AdminLoadingState />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <ScreenStatusBar barStyle="light-content" backgroundColor={adminColors.brand} />

      {/* ── Top Header Banner ── */}
      <View style={styles.headerBanner}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          activeOpacity={0.8}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{poNumber} · Receipt</Text>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── 1. PO Summary ── */}
        <Text style={styles.sectionHeading}>PO summary</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>PO number</Text>
            <Text style={styles.detailValueBold}>{poNumber}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Source listing</Text>
            <Text style={styles.detailValueBold}>{view?.listingId ?? ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Farmer</Text>
            <Text style={styles.detailValueBold}>{view?.farmer ?? ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Product, grade</Text>
            <Text style={styles.detailValueBold}>{view?.produce ?? ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Ordered quantity</Text>
            <Text style={styles.detailValueBold}>{agreedQty}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Agreed unit price</Text>
            <Text style={styles.detailValueBold}>{view?.agreedPrice ?? ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Total amount</Text>
            <Text style={styles.detailValueBold}>
              {view ? `${view.agreedPrice} · total ${view.total}` : ADMIN_NO_VALUE}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Warehouse</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Purchase status</Text>
            <Text style={styles.detailValueBold}>{purchaseStatus}</Text>
          </View>

          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Listing negotiation</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* ── 2. Goods Receipt ── */}
        <Text style={[styles.sectionHeading, { marginTop: 20 }]}>Goods receipt</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Goods receipt ID</Text>
            <Text style={styles.detailValueBold}>
              {receipt?.grnNumber ?? ADMIN_NO_VALUE}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Received</Text>
            <Text style={styles.detailValueBold}>
              {receipt?.receivedAt ? formatAdminDay(receipt.receivedAt) : ADMIN_NO_VALUE}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>PO number</Text>
            <Text style={styles.detailValueBold}>{poNumber}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Warehouse</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Gross quantity</Text>
            <Text style={styles.detailValueBold}>{agreedQty}</Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Receipt notes</Text>
            <Text style={[styles.detailValueBold, { color: adminColors.muted, fontWeight: '500' }]}>
              {ADMIN_NO_VALUE}
            </Text>
          </View>

          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Receipt photos</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>

          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Recorded by</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* ── 3. Quality Check ── */}
        <Text style={[styles.sectionHeading, { marginTop: 20 }]}>Quality check</Text>
        {qualityChecks.map((qc) => (
          <View key={qc.id} style={[styles.card, { marginBottom: 12 }]}>
            <Text style={styles.qualityCheckTitle}>{qc.title}</Text>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Result</Text>
              <Text style={styles.detailValueBold}>{qc.result}</Text>
            </View>
            <View style={styles.detailRow}>
              <Text style={styles.detailLabel}>Notes</Text>
              <Text style={styles.detailValueBold}>{qc.notes}</Text>
            </View>
            <View style={[styles.detailRow, styles.detailRowLast]}>
              <Text style={styles.detailLabel}>Evidence</Text>
              <Text style={styles.detailValueBold}>{qc.evidence}</Text>
            </View>
          </View>
        ))}

        {/* ── 4. Decision ── */}
        <Text style={[styles.sectionHeading, { marginTop: 12 }]}>Decision</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Outcome</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Gross quantity</Text>
            <Text style={styles.detailValueBold}>{agreedQty}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Accepted quantity</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Rejected quantity</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Unaccounted</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Rejection reason</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Decision notes</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Decision by</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Decision date</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* Inventory Queue Banner */}
        <View style={styles.infoBanner}>
          <Text style={styles.infoBannerText}>
            {poNumber}
          </Text>
        </View>

        {/* ── 5. Quality Counter-Offer ── */}
        <Text style={[styles.sectionHeading, { marginTop: 18 }]}>Quality counter-offer</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Listing negotiation</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Goods receipt</Text>
            <Text style={styles.detailValueBold}>
              {receipt ? `${receipt.grnNumber} · PO ${poNumber}` : ADMIN_NO_VALUE}
            </Text>
          </View>
        </View>

        {/* Intimate Payout CTA Button (disabled: no endpoint) */}
        <TouchableOpacity
          style={[styles.payoutButton, { opacity: 0.45 }]}
          disabled
          accessibilityState={{ disabled: true }}
          accessibilityHint={t('wiringSales.poReceipt.intimateUnavailable')}
          activeOpacity={0.8}
        >
          <Text style={styles.payoutButtonText}>Intimate Payout</Text>
        </TouchableOpacity>
        <Text style={[styles.detailLabel, { marginTop: 8 }]}>{t('wiringSales.poReceipt.intimateUnavailable')}</Text>

        <View style={{ height: adminSpacing.xxxl }} />
      </ScrollView>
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
    paddingTop: adminSpacing.md,
    paddingHorizontal: adminSpacing.md,
    paddingBottom: adminSpacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
    letterSpacing: -0.3,
  },
  scroll: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  scrollContent: {
    paddingHorizontal: adminSpacing.md,
    paddingTop: 16,
    paddingBottom: adminSpacing.xxxl,
  },
  sectionHeading: {
    ...adminType.sectionHead,
    color: adminColors.brandDeep,
    marginBottom: 10,
  },
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 16,
    paddingVertical: 4,
    ...adminShadow.sm,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9.5,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
    borderStyle: 'dashed',
  },
  detailRowLast: {
    borderBottomWidth: 0,
  },
  detailLabel: {
    ...adminType.body,
    color: adminColors.muted,
    flex: 1,
  },
  detailValueBold: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
    textAlign: 'right',
    flexShrink: 1,
  },
  qualityCheckTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    paddingTop: 10,
    paddingBottom: 4,
  },
  infoBanner: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 12,
  },
  infoBannerText: {
    ...adminType.body,
    fontWeight: '700',
    color: adminColors.ink,
  },
  payoutButton: {
    height: 48,
    borderWidth: 1.5,
    borderColor: adminColors.brand,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: adminColors.card,
    marginTop: 18,
  },
  payoutButtonText: {
    ...adminType.rowTitle,
    color: adminColors.brand,
  },
});
