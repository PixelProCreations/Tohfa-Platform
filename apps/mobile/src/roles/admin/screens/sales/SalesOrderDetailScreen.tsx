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
import {
  adminColors,
  adminRadius,
  adminShadow,
  adminSpacing,
  adminType,
} from '../../theme';
import { getAdminOrder, type AdminOrderDetailDto } from '../../api/orders';
import { useAdminQuery } from '../../api/hooks';
import { adminKeys } from '../../api/queryKeys';
import { t } from '../../i18n';
import { ADMIN_NO_VALUE } from '../../utils/noValue';
import { moneyText } from '../dashboard/saOverviewFormat';
import { AdminErrorState, AdminLoadingState } from '../warehouse/shared/AsyncStates';
import { toOrderDetail } from '../warehouse/orders/mappers';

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

export interface SalesOrderDetailScreenProps {
  orderId: string;
  onBack: () => void;
}

/** One sales order, read only: GET /admin/orders/{id}. What the API does not send is the dash. */
export function SalesOrderDetailScreen({ orderId, onBack }: SalesOrderDetailScreenProps) {
  const query = useAdminQuery(
    adminKeys.scoped('orders', undefined, { resource: 'salesDetail', id: orderId }),
    (signal) => getAdminOrder(orderId, signal),
  );
  const dto = query.data;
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
          accessibilityLabel="Back to sales orders"
        >
          <BackArrowWhiteIcon size={22} color={adminColors.onBrand} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Sales details</Text>
      </View>
      {dto !== undefined ? (
        <SalesOrderBody dto={dto} />
      ) : query.isError ? (
        <AdminErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <AdminLoadingState variant="detail" screenName="sales-order-detail" />
      )}
    </SafeAreaView>
  );
}

function SalesOrderBody({ dto }: { dto: AdminOrderDetailDto }) {
  const order = toOrderDetail(dto, new Date());
  const statusColor =
    order.tone === 'danger' ? adminColors.danger.text : order.tone === 'success' ? adminColors.success.text : adminColors.ink;
  // The API says whether an order is paid, not how much of it: only a paid order has a known amount.
  const isPaid = dto.paymentStatus === 'PAID';
  const paymentColor = isPaid ? adminColors.success.text : adminColors.ink;
  const amountPaid = isPaid ? order.totals.totalLabel : ADMIN_NO_VALUE;
  const amountPending = isPaid ? moneyText('0.00') : ADMIN_NO_VALUE;
  const customerCode = dto.buyer.customerCode ?? ADMIN_NO_VALUE;
  const deliveryDay = order.deliveryDateLabel ?? ADMIN_NO_VALUE;
  const completed = order.completedLabel ?? 'Not completed';

  return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* ── A · Order summary ── */}
        <Text style={styles.sectionHeading}>A · Order summary</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Sales order ID</Text>
            <Text style={styles.detailValueBold}>{order.orderNumber}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Channel</Text>
            <Text style={styles.detailValueBold}>{dto.channel}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Order date and time</Text>
            <Text style={styles.detailValueBold}>{order.placedLabel || ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Order status</Text>
            <Text
              style={[
                styles.detailValueBold,
                { color: statusColor },
              ]}
            >
              {order.statusLabel}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Customer or business</Text>
            <Text style={styles.detailValueBold}>
              {order.buyerName} ({customerCode})
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Assigned warehouse</Text>
            <Text style={styles.detailValueBold}>{order.warehouseName}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Invoice reference</Text>
            <Text style={styles.detailValueBold}>{dto.invoice?.invoiceNumber ?? ADMIN_NO_VALUE}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Payment reference</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* ── B · Customer details ── */}
        <Text style={[styles.sectionHeading, { marginTop: 20 }]}>B · Customer details</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Customer ID</Text>
            <Text style={styles.detailValueBold}>{customerCode}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Name</Text>
            <Text style={styles.detailValueBold}>{order.buyerName}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Contact</Text>
            <Text style={styles.detailValueBold}>{order.buyerMobileMasked ?? ADMIN_NO_VALUE}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Delivery or pickup reference</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        {/* ── C · Order items ── */}
        <Text style={[styles.sectionHeading, { marginTop: 20 }]}>C · Order items</Text>
        <View style={[styles.card, { paddingVertical: 12 }]}>
          {order.lines.map((line) => (
            <View key={line.key}>
              <Text style={styles.itemTitle}>
                {line.name} · {line.gradeLabel}
              </Text>
              <Text style={styles.itemSubtitle}>{line.qtyDetail}</Text>
              <Text style={styles.itemSubtitle}>Line total {line.lineTotalLabel}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.itemFootnote}>
          Order total {order.totals.totalLabel} · GST {order.totals.gstLabel} · Delivery {order.totals.deliveryFeeLabel} · Discount {order.totals.discountLabel}
        </Text>

        {/* ── D · Payment summary ── */}
        <Text style={[styles.sectionHeading, { marginTop: 18 }]}>D · Payment summary</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Payment reference</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Method</Text>
            <Text style={styles.detailValueBold}>{order.paymentMethodLabel}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Payment status</Text>
            <Text style={[styles.detailValueBold, { color: paymentColor }]}>
              {order.paymentStatusLabel}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Amount paid</Text>
            <Text style={styles.detailValueBold}>{amountPaid}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Amount pending</Text>
            <Text style={styles.detailValueBold}>{amountPending}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Refund reference</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>
        <Text style={styles.itemFootnote}>
          Payment success does not mean the order is fulfilled. {t('moduleWiring.sales.paidNote')}
        </Text>

        {/* ── E · Fulfilment ── */}
        <Text style={[styles.sectionHeading, { marginTop: 18 }]}>E · Fulfilment</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Fulfilment status</Text>
            <Text
              style={[
                styles.detailValueBold,
                { color: statusColor },
              ]}
            >
              {order.statusLabel}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Inventory allocation reference</Text>
            <Text style={styles.detailValueBold}>Not recorded</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Warehouse</Text>
            <Text style={styles.detailValueBold}>{order.warehouseName}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Pickup or delivery</Text>
            <Text style={styles.detailValueBold}>
              {order.fulfilmentLabel} · {deliveryDay}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Completed</Text>
            <Text style={styles.detailValueBold}>
              {completed}
            </Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Recorded exception</Text>
            <Text style={styles.detailValueBold}>
              {ADMIN_NO_VALUE}
            </Text>
          </View>
        </View>
        <Text style={styles.itemFootnote}>
          Stock allocation is handled by Inventory & Warehouse and Reserve & Allocation. No status-changing action is offered here.
        </Text>

        {/* ── F · Timeline ── */}
        <Text style={[styles.sectionHeading, { marginTop: 18 }]}>F · Timeline</Text>
        <View style={styles.card}>
          {order.timeline.length === 0 ? <Text style={styles.timelineMeta}>{t('moduleWiring.sales.noHistory')}</Text> : null}
          {order.timeline.map((entry, index) => (
            <View key={entry.key} style={[styles.timelineItem, index === order.timeline.length - 1 && { borderBottomWidth: 0 }]}>
              <Text style={styles.timelineMeta}>{entry.atLabel}</Text>
              <Text style={styles.timelineTitle}>{entry.label}</Text>
            </View>
          ))}
        </View>

        {/* ── G · Payment Details ── */}
        <Text style={[styles.sectionHeading, { marginTop: 18 }]}>G · Payment Details</Text>
        <View style={styles.card}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Payment reference</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Payment method</Text>
            <Text style={styles.detailValueBold}>{order.paymentMethodLabel}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Payment status</Text>
            <Text style={[styles.detailValueBold, { color: paymentColor }]}>
              {order.paymentStatusLabel}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Amount paid</Text>
            <Text style={styles.detailValueBold}>{amountPaid}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Amount pending</Text>
            <Text style={styles.detailValueBold}>{amountPending}</Text>
          </View>
          <View style={[styles.detailRow, styles.detailRowLast]}>
            <Text style={styles.detailLabel}>Refund reference</Text>
            <Text style={styles.detailValueBold}>{ADMIN_NO_VALUE}</Text>
          </View>
        </View>

        <View style={{ height: adminSpacing.xxxl }} />
      </ScrollView>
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
    ...adminType.rowTitle,
    color: adminColors.ink,
    textAlign: 'right',
    flexShrink: 1,
  },
  itemTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
    marginBottom: 4,
  },
  itemSubtitle: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginTop: 2,
  },
  itemFootnote: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 8,
    lineHeight: 16,
    paddingHorizontal: 2,
  },
  timelineItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: adminColors.border,
    borderStyle: 'dashed',
  },
  timelineMeta: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    marginBottom: 2,
  },
  timelineTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
});
