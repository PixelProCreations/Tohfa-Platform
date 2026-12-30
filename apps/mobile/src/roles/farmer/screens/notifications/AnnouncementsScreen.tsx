/**
 * Read-only list of system announcements the farmer can see
 * (GET /system-messages; SYSTEM_WIDE ones for a farmer). Live check D-15:
 * these reached the farmer through the API but the app had no screen for them.
 * Tap marks a message read and expands its full text.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { EmptyState, SafeAreaView, ScreenStatusBar } from '@tohfa/mobile-ui';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, radius, spacing, typography } from '../../theme';
import {
  listSystemMessages,
  markMessageReadInList,
  markSystemMessageRead,
  sortSystemMessages,
  type SystemMessage,
  type SystemMessageType,
} from '../../../../shell/notifications/systemMessages';

const TYPE_KEYS = {
  GENERAL: 'farmer.announcements.type.GENERAL',
  MAINTENANCE: 'farmer.announcements.type.MAINTENANCE',
  ALERT: 'farmer.announcements.type.ALERT',
  PROMOTION: 'farmer.announcements.type.PROMOTION',
} as const satisfies Record<SystemMessageType, string>;

function ChevronLeftIcon(): React.JSX.Element {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path d="M15 19L8 12L15 5" stroke={P.ink} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function formatDate(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

export function AnnouncementsScreen({ onBack }: { onBack: () => void }): React.JSX.Element {
  const [items, setItems] = useState<SystemMessage[]>([]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await listSystemMessages({ limit: 50 });
      setItems(sortSystemMessages(res.items));
    } catch (err) {
      console.warn('Failed to load announcements:', err);
      setError(t('farmer.notifications.error.message'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const onPressItem = (item: SystemMessage) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
    if (!item.isRead) {
      setItems((prev) => markMessageReadInList(prev, item.id, new Date().toISOString()));
      void markSystemMessageRead(item.id).catch((err) => console.warn('Failed to mark announcement read:', err));
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.common.back')}
        >
          <ChevronLeftIcon />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={2}>
          {t('farmer.announcements.title')}
        </Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.brandGreen} />
        </View>
      ) : error !== null ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>{t('farmer.notifications.error.title')}</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void load()} accessibilityRole="button">
            <Text style={styles.retryText}>{t('farmer.common.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(true)}
              colors={[colors.brandGreen]}
              tintColor={colors.brandGreen}
            />
          }
        >
          {items.length === 0 ? (
            <EmptyState
              variant="screen"
              iconName="notifications"
              title={t('farmer.announcements.empty.title')}
              message={t('farmer.announcements.empty.subtitle')}
            />
          ) : (
            items.map((item) => {
              const isOpen = expanded.has(item.id);
              return (
                <TouchableOpacity
                  key={item.id}
                  activeOpacity={0.85}
                  onPress={() => onPressItem(item)}
                  style={[styles.card, item.isRead ? styles.cardRead : styles.cardUnread]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                >
                  <View style={styles.titleRow}>
                    <Text style={styles.typeLabel}>{t(TYPE_KEYS[item.type] ?? TYPE_KEYS.GENERAL)}</Text>
                    {!item.isRead && <View style={styles.unreadDot} />}
                  </View>
                  <Text style={styles.title}>{item.title}</Text>
                  <Text style={styles.body} numberOfLines={isOpen ? undefined : 3}>
                    {item.body}
                  </Text>
                  <View style={styles.footer}>
                    <Text style={styles.date}>{formatDate(item.startsAt)}</Text>
                    <Text style={styles.toggle}>
                      {isOpen ? t('farmer.announcements.showLess') : t('farmer.announcements.showMore')}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: P.paleStoneBgAlt },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.smMd,
    backgroundColor: P.white,
  },
  backButton: {
    width: spacing.xxxl,
    height: spacing.xxxl,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: P.twGray200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: typography.title,
    fontWeight: '700',
    color: P.twGray900,
    marginLeft: spacing.md,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xxl },
  errorTitle: { fontSize: typography.bodyLarge, fontWeight: '700', color: P.twGray900, marginBottom: spacing.xsSm },
  errorText: { fontSize: typography.body, color: P.twGray600, textAlign: 'center', marginBottom: spacing.lg },
  retryButton: {
    backgroundColor: colors.brandGreen,
    paddingHorizontal: spacing.input,
    paddingVertical: spacing.smMd,
    borderRadius: radius.lg,
  },
  retryText: { color: P.white, fontSize: typography.body, fontWeight: '600' },
  list: { padding: spacing.lg, paddingBottom: spacing.largeSection },
  card: {
    backgroundColor: P.white,
    borderRadius: radius.xl,
    padding: spacing.mdLg,
    marginBottom: spacing.smMd,
  },
  cardUnread: { borderWidth: 1.5, borderColor: P.twGreen500 },
  cardRead: { borderWidth: 1, borderColor: P.twGray200 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  typeLabel: { fontSize: typography.bodySmall, fontWeight: '700', color: P.twGreen700 },
  unreadDot: { width: spacing.sm, height: spacing.sm, borderRadius: radius.full, backgroundColor: P.twGreen600 },
  title: { fontSize: typography.bodyLarge, fontWeight: '700', color: P.twGray900, marginTop: spacing.xs },
  body: { fontSize: typography.body, color: P.twGray600, marginTop: spacing.xs },
  footer: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xsSm },
  date: { fontSize: typography.bodySmall, color: P.twGray400 },
  toggle: { fontSize: typography.bodySmall, fontWeight: '600', color: P.twGreen700 },
});
