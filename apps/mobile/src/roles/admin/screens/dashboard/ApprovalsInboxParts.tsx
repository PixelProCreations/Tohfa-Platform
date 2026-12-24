/**
 * Presentational pieces of the Approvals Inbox (ApprovalsInboxScreen.tsx):
 * the type filter chip, the inbox row card, the first-load skeleton, and the
 * screen's styles. No data reads here; every colour, size and radius comes
 * from the admin theme.
 */
import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { ADMIN_BUTTON_HEIGHT, ADMIN_MIN_TOUCH, adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType, type AdminTone } from '../../theme';
import {
  CashBillIcon,
  ChevronRightIcon,
  ClipboardListIcon,
  HistoryClockIcon,
  PackageBoxIcon,
  ShieldCheckIcon,
  SwitchArrowsIcon,
  UserPlusIcon,
} from '../../components/AdminIcons';
import { AdminStatusBadge } from '../../components/AdminStatusBadge';
import { t } from '../../i18n';
import type { ApprovalItem } from './ApprovalsInboxScreen';

type ApprovalType = ApprovalItem['type'];

export const ICON_SIZE = adminSpacing.lg + adminSpacing.xs;
export const CONTROL_SIZE = ADMIN_MIN_TOUCH;
export const HIT_SLOP = { top: adminSpacing.xs, bottom: adminSpacing.xs, left: adminSpacing.xs, right: adminSpacing.xs };

/** The tint of each kind's icon chip: an identity colour, not a status. */
const TYPE_TONE: Readonly<Record<ApprovalType, AdminTone>> = {
  payout: 'info',
  transfer: 'purple',
  promotion: 'brandSoft',
  stock: 'warning',
  farmer_application: 'brandSoft',
  listing: 'success',
};

function TypeIcon({ type, size, color }: { type: ApprovalType; size: number; color: string }) {
  switch (type) {
    case 'payout':
      return <CashBillIcon size={size} color={color} />;
    case 'transfer':
      return <SwitchArrowsIcon size={size} color={color} />;
    case 'promotion':
      return <ShieldCheckIcon size={size} color={color} />;
    case 'stock':
      return <PackageBoxIcon size={size} color={color} />;
    case 'farmer_application':
      return <UserPlusIcon size={size} color={color} />;
    case 'listing':
      return <ClipboardListIcon size={size} color={color} />;
  }
}


export function FilterChip({ id, label, count, active, onPress }: { id: string; label: string; count: number; active: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      testID={`saApprovals.chip.${id}`}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive]}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={t('saApprovals.chipA11y', { label, count })}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
        {label}
      </Text>
      <View style={[styles.chipCount, active && styles.chipCountActive]}>
        <Text style={[styles.chipCountText, active && styles.chipCountTextActive]}>{count}</Text>
      </View>
    </TouchableOpacity>
  );
}

/** One inbox row: kind icon, kind + status, the title (wraps to two lines), the waiting line, and a chevron. */
export function InboxCard({ item, onPress }: { item: ApprovalItem; onPress: () => void }) {
  const tone = adminColors[TYPE_TONE[item.type]];
  return (
    <TouchableOpacity
      testID={`saApprovals.card.${item.type}.${item.id}`}
      style={styles.card}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={t('saApprovals.cardA11y', { category: item.category, title: item.title, status: item.statusText, meta: item.meta })}
      accessibilityHint={t('saApprovals.openHint')}
    >
      <View style={[styles.typeIcon, { backgroundColor: tone.bg }]}>
        <TypeIcon type={item.type} size={ICON_SIZE + adminSpacing.xs} color={tone.text} />
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardTopRow}>
          <Text style={styles.cardCategory} numberOfLines={1}>
            {item.category}
          </Text>
          <AdminStatusBadge label={item.statusText} tone={item.statusTone ?? 'warning'} size="sm" style={styles.cardBadge} />
        </View>
        <Text style={styles.cardTitle} numberOfLines={2}>
          {item.title}
        </Text>
        <View style={styles.cardMetaRow}>
          <HistoryClockIcon size={ICON_SIZE - adminSpacing.xs} color={adminColors.muted} />
          <Text style={styles.cardMeta} numberOfLines={2}>
            {item.meta}
          </Text>
        </View>
      </View>
      <ChevronRightIcon size={ICON_SIZE} color={adminColors.muted} />
    </TouchableOpacity>
  );
}

/** First-load placeholder: three card-shaped blocks under a spinner, so the layout does not jump. */
export function LoadingCards() {
  return (
    <View testID="saApprovals.loading" accessibilityLabel={t('saApprovals.loading')} accessibilityRole="progressbar">
      <View style={styles.loadingRow}>
        <ActivityIndicator size="small" color={adminColors.brand} />
        <Text style={styles.stateText}>{t('saApprovals.loading')}</Text>
      </View>
      {SKELETON_ROWS.map((k) => (
        <View key={k} style={[styles.card, styles.skeletonCard]}>
          <View style={[styles.typeIcon, styles.skeletonFill]} />
          <View style={styles.cardBody}>
            <View style={[styles.skeletonLine, styles.skeletonShort]} />
            <View style={styles.skeletonLine} />
            <View style={[styles.skeletonLine, styles.skeletonMid]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const SKELETON_ROWS = ['a', 'b', 'c'] as const;
const TYPE_ICON_SIZE = adminSpacing.largeSection + adminSpacing.xs;

export const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: adminColors.canvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.md,
    gap: adminSpacing.sm,
  },
  backButton: {
    width: ADMIN_MIN_TOUCH,
    height: ADMIN_MIN_TOUCH,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    ...adminType.title,
    color: adminColors.onBrand,
  },
  headerSubtitle: {
    ...adminType.readableMeta,
    color: adminOverlay.headerSubtitle,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: adminSpacing.md,
    paddingBottom: adminSpacing.xxl,
  },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.sm,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.md,
    height: CONTROL_SIZE,
    gap: adminSpacing.sm,
  },
  searchInput: {
    flex: 1,
    ...adminType.readableBody,
    color: adminColors.ink,
    paddingVertical: 0,
  },
  searchClear: {
    padding: adminSpacing.xs,
  },
  filterBtn: {
    width: CONTROL_SIZE,
    height: CONTROL_SIZE,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.card,
    borderWidth: 1,
    borderColor: adminColors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    backgroundColor: adminColors.brandTint,
    borderColor: adminColors.brandSoft.border,
  },
  chipScroll: {
    marginHorizontal: -adminSpacing.md,
    marginBottom: adminSpacing.xs,
  },
  chipRow: {
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    gap: adminSpacing.sm,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: adminSpacing.largeSection,
    paddingLeft: adminSpacing.md,
    paddingRight: adminSpacing.sm,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    backgroundColor: adminColors.card,
    gap: adminSpacing.sm,
  },
  chipActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  chipText: {
    ...adminType.readableLabel,
    color: adminColors.ink,
  },
  chipTextActive: {
    color: adminColors.onBrand,
  },
  chipCount: {
    minWidth: adminSpacing.xl,
    paddingHorizontal: adminSpacing.xsSm,
    paddingVertical: adminSpacing.xs / 2,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.canvas,
    alignItems: 'center',
  },
  chipCountActive: {
    backgroundColor: adminColors.card,
  },
  chipCountText: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  chipCountTextActive: {
    color: adminColors.brandDeep,
  },
  filterCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: adminSpacing.sm,
    minHeight: ADMIN_MIN_TOUCH,
  },
  filterDropdownPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.xs,
    minHeight: ADMIN_MIN_TOUCH,
    flexShrink: 1,
  },
  filterCountText: {
    ...adminType.readableLabel,
    color: adminColors.ink,
    flexShrink: 1,
  },
  clearLink: {
    minHeight: ADMIN_MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: adminSpacing.sm,
  },
  clearLinkText: {
    ...adminType.readableLabel,
    color: adminColors.brandDeep,
  },
  approvalsList: {
    gap: adminSpacing.sm,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.md,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    padding: adminSpacing.md,
    minHeight: ADMIN_BUTTON_HEIGHT + adminSpacing.xxl,
    ...adminShadow.sm,
  },
  typeIcon: {
    width: TYPE_ICON_SIZE,
    height: TYPE_ICON_SIZE,
    borderRadius: adminRadius.md,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: adminSpacing.xs,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  cardCategory: {
    ...adminType.caption,
    color: adminColors.muted,
    flex: 1,
  },
  cardBadge: {
    flexShrink: 0,
    maxWidth: '55%',
  },
  cardTitle: {
    ...adminType.readableValue,
    color: adminColors.ink,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: adminSpacing.xs,
  },
  cardMeta: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    flex: 1,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: adminSpacing.sm,
    paddingVertical: adminSpacing.sm,
  },
  skeletonCard: {
    marginTop: adminSpacing.sm,
    opacity: 0.7,
  },
  skeletonFill: {
    backgroundColor: adminColors.dashboard.track,
  },
  skeletonLine: {
    height: adminSpacing.md,
    borderRadius: adminRadius.xs,
    backgroundColor: adminColors.dashboard.track,
  },
  skeletonShort: {
    width: '40%',
  },
  skeletonMid: {
    width: '70%',
  },
  stateBox: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.lg,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.xl,
    paddingHorizontal: adminSpacing.lg,
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  errorBox: {
    borderColor: adminColors.danger.border,
  },
  stateIcon: {
    width: TYPE_ICON_SIZE + adminSpacing.sm,
    height: TYPE_ICON_SIZE + adminSpacing.sm,
    borderRadius: adminRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: adminSpacing.xs,
  },
  stateTitle: {
    ...adminType.readableValue,
    color: adminColors.ink,
    textAlign: 'center',
  },
  stateText: {
    ...adminType.readableMeta,
    color: adminColors.muted,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: adminSpacing.xs,
    minHeight: ADMIN_MIN_TOUCH,
    minWidth: ADMIN_BUTTON_HEIGHT * 3,
    paddingHorizontal: adminSpacing.xl,
    borderRadius: adminRadius.md,
    backgroundColor: adminColors.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    ...adminType.readableValue,
    color: adminColors.onBrand,
  },
  secondaryBtn: {
    marginTop: adminSpacing.xs,
    minHeight: ADMIN_MIN_TOUCH,
    paddingHorizontal: adminSpacing.xl,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.brandSoft.border,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    ...adminType.readableValue,
    color: adminColors.brandDeep,
  },
});
