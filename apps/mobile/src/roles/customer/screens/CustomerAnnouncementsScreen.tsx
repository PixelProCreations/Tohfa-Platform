/**
 * Read-only system announcements for the customer (GET /system-messages: a
 * customer sees SYSTEM_WIDE ones only). Live check D-15: they reached the
 * customer through the API but the app had no screen for them. Reached from
 * the Notifications screen; a tap marks the message read and expands it.
 */
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { EmptyState } from '@tohfa/mobile-ui';
import { customerColors, customerFonts, customerRadius, customerSpacing, customerType } from '../theme';
import {
  listSystemMessages,
  markMessageReadInList,
  markSystemMessageRead,
  sortSystemMessages,
  type SystemMessage,
  type SystemMessageType,
} from '../../../shell/notifications/systemMessages';
import { toggleExpanded } from '../api/notifications';
import { mapProblem } from '../api/problem';
import { useRefetchOnForeground } from '../hooks/useRefetchOnForeground';
import { t } from '../../../i18n/customer';

const QUERY_KEY = ['system-messages', 'list'] as const;

const TYPE_KEYS = {
  GENERAL: 'customer.announcements.type.GENERAL',
  MAINTENANCE: 'customer.announcements.type.MAINTENANCE',
  ALERT: 'customer.announcements.type.ALERT',
  PROMOTION: 'customer.announcements.type.PROMOTION',
} as const satisfies Record<SystemMessageType, string>;

const BackArrowSvg = () => (
  <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
    <Path
      d="M19 12H5M5 12L12 19M5 12L12 5"
      stroke={customerColors.heading}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
);

function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

export interface CustomerAnnouncementsScreenProps {
  onBack?: () => void;
}

export const CustomerAnnouncementsScreen: React.FC<CustomerAnnouncementsScreenProps> = ({ onBack }) => {
  const insets = useSafeAreaInsets();
  const headerTopPadding =
    insets.top > 0 ? insets.top + customerSpacing.sm : Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) + customerSpacing.md : customerSpacing.base;
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: ({ signal }) => listSystemMessages({ limit: 50 }, signal).then((r) => sortSystemMessages(r.items)),
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);
  useRefetchOnForeground(query.refetch);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await query.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [query]);

  const onPress = (item: SystemMessage) => {
    setExpanded((prev) => toggleExpanded(prev, item.id));
    if (!item.isRead) {
      qc.setQueryData<SystemMessage[]>(QUERY_KEY, (prev) =>
        prev === undefined ? prev : markMessageReadInList(prev, item.id, new Date().toISOString()),
      );
      void markSystemMessageRead(item.id).catch(() => qc.invalidateQueries({ queryKey: QUERY_KEY }));
    }
  };

  const items = query.data ?? [];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <View style={[styles.headerRow, { paddingTop: headerTopPadding }]}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onBack}
          style={styles.circleIconButton}
          accessibilityRole="button"
          accessibilityLabel={t('customer.announcements.back')}
        >
          <BackArrowSvg />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={2}>
          {t('customer.announcements.title')}
        </Text>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[customerColors.primary]} />}
      >
        {query.isPending && <ActivityIndicator color={customerColors.primary} style={styles.spinner} />}

        {query.isError && items.length === 0 && (
          <View style={styles.stateBox}>
            <Text style={styles.stateTitle}>{t('customer.announcements.errorTitle')}</Text>
            <Text style={styles.stateBody}>{mapProblem(query.error).message}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={() => void query.refetch()} accessibilityRole="button">
              <Text style={styles.retryText}>{t('customer.notifications.retry')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {query.isSuccess && items.length === 0 && (
          <EmptyState
            iconName="notifications"
            title={t('customer.announcements.emptyTitle')}
            message={t('customer.announcements.emptyBody')}
          />
        )}

        {items.map((item) => {
          const isOpen = expanded.has(item.id);
          return (
            <TouchableOpacity
              key={item.id}
              activeOpacity={0.7}
              style={styles.card}
              onPress={() => onPress(item)}
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={item.isRead ? item.title : `${item.title}, ${t('customer.announcements.unread')}`}
            >
              <View style={styles.cardTop}>
                <Text style={styles.typeLabel}>{t(TYPE_KEYS[item.type] ?? TYPE_KEYS.GENERAL)}</Text>
                {!item.isRead && <View style={styles.unreadDot} />}
              </View>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.body} numberOfLines={isOpen ? undefined : 3}>
                {item.body}
              </Text>
              <View style={styles.cardTop}>
                <Text style={styles.meta}>{formatDate(item.startsAt)}</Text>
                <Text style={styles.toggle}>
                  {isOpen ? t('customer.announcements.showLess') : t('customer.announcements.showMore')}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: customerColors.white },
  flex: { flex: 1 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: customerSpacing.md,
    paddingHorizontal: customerSpacing.base,
    paddingBottom: customerSpacing.md,
  },
  circleIconButton: {
    width: customerSpacing.xxl,
    height: customerSpacing.xxl,
    borderRadius: customerRadius.pill,
    borderWidth: 1,
    borderColor: customerColors.heading,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: customerType.section.fontSize,
    color: customerColors.heading,
    fontFamily: customerFonts.editorial,
  },
  scrollContent: { paddingHorizontal: customerSpacing.base, paddingBottom: customerSpacing.xxxl },
  spinner: { marginTop: customerSpacing.base },
  card: {
    borderWidth: 1,
    borderColor: customerColors.palette.grey.smoke,
    borderRadius: customerRadius.md,
    padding: customerSpacing.md,
    marginBottom: customerSpacing.sm,
    gap: customerSpacing.xs,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  typeLabel: { fontSize: customerType.meta.fontSize, color: customerColors.primary, fontFamily: customerFonts.semibold },
  unreadDot: {
    width: customerSpacing.sm,
    height: customerSpacing.sm,
    borderRadius: customerRadius.pill,
    backgroundColor: customerColors.legacy.red,
  },
  title: { fontSize: customerType.support.fontSize, color: customerColors.body, fontFamily: customerFonts.semibold },
  body: { fontSize: customerType.meta.fontSize, color: customerColors.muted, fontFamily: customerFonts.regular },
  meta: { fontSize: customerType.meta.fontSize, color: customerColors.muted, fontFamily: customerFonts.regular },
  toggle: { fontSize: customerType.meta.fontSize, color: customerColors.primary, fontFamily: customerFonts.semibold },
  stateBox: { alignItems: 'center', paddingVertical: customerSpacing.xxxl, paddingHorizontal: customerSpacing.xl },
  stateTitle: { fontSize: customerType.support.fontSize, color: customerColors.heading, fontFamily: customerFonts.editorial },
  stateBody: { fontSize: customerType.meta.fontSize, color: customerColors.muted, textAlign: 'center', marginTop: customerSpacing.xs },
  retryButton: {
    marginTop: customerSpacing.base,
    paddingHorizontal: customerSpacing.lg,
    paddingVertical: customerSpacing.sm,
    borderRadius: customerRadius.pill,
    borderWidth: 1,
    borderColor: customerColors.primary,
  },
  retryText: { fontSize: customerType.support.fontSize, color: customerColors.primary, fontFamily: customerFonts.semibold },
});
