import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ScreenStatusBar, SafeAreaView, EmptyState } from '@tohfa/mobile-ui';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import { t } from '../../../../i18n/farmer';
import { authPalette as P, colors, spacing, typography } from '../../theme';
import {
  listNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
  type NotificationItem as ApiNotificationItem,
} from '../../api/notifications';
import {
  farmerNotificationEvent,
  farmerNotificationHasOfferAction,
  farmerNotificationIcon,
  farmerNotificationTab,
  farmerNotificationTarget,
  type FarmerNotificationIcon,
  type FarmerNotificationTab,
  type FarmerNotificationTarget,
} from './notificationRouting';

// --- SVG Icons for Notifications ---

function ChevronLeftIcon({ color = P.ink, size = 20 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 19L8 12L15 5" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CartIcon({ color = P.twAmber600, size = 22 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M3 3H5.2L7.3 14.2C7.4 14.8 7.9 15.3 8.6 15.3H18.2C18.8 15.3 19.3 14.8 19.4 14.2L20.7 7.2C20.8 6.5 20.3 6 19.6 6H6.1"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="9" cy="19.5" r="1.5" fill={color} />
      <Circle cx="17.5" cy="19.5" r="1.5" fill={color} />
    </Svg>
  );
}

function AlertTriangleIcon({ color = P.twRed600, size = 22 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3L2 20H22L12 3Z" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="12" y1="9" x2="12" y2="13" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="12" cy="17" r="1" fill={color} />
    </Svg>
  );
}

function CheckmarkIcon({ color = P.twGreen600, size = 22 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12.5L9.5 17L19 7" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

function CalendarIcon({ color = P.twOrange600, size = 22 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="17" rx="3" stroke={color} strokeWidth="2" />
      <Line x1="3" y1="9" x2="21" y2="9" stroke={color} strokeWidth="2" />
      <Line x1="8" y1="2" x2="8" y2="5" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="16" y1="2" x2="16" y2="5" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function ClipboardCheckIcon({ color = P.sky600, size = 22 }: { color?: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="4" width="16" height="17" rx="2.5" stroke={color} strokeWidth="2" />
      <Path d="M8.5 12L11 14.5L16 9" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// --- Types ---

export type NotificationCategory = 'all' | 'reminders' | 'approvals' | 'alerts' | 'success';

interface UINotificationItem {
  id: string;
  section: 'TODAY' | 'YESTERDAY' | 'EARLIER';
  /** null = shown under All only (an event this screen does not know). */
  category: FarmerNotificationTab | null;
  title: string;
  message: string;
  time: string;
  hasAction?: boolean | undefined;
  actionLabel?: string | undefined;
  isUnread: boolean;
  iconBg: string;
  iconColor: string;
  iconType: FarmerNotificationIcon;
  target: FarmerNotificationTarget | null;
}

interface NotificationsScreenProps {
  onBack: () => void;
  /** Opens the screen a notification is about (see notificationRouting.ts). */
  onOpenTarget?: (target: FarmerNotificationTarget) => void;
  /** Opens the read-only system announcements list. */
  onOpenAnnouncements?: () => void;
}

// --- Helpers ---

function getSection(createdAt: string): 'TODAY' | 'YESTERDAY' | 'EARLIER' {
  const date = new Date(createdAt);
  const now = new Date();

  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return 'TODAY';
  }

  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return 'YESTERDAY';
  }

  return 'EARLIER';
}

function formatRelativeTime(createdAt: string): string {
  const date = new Date(createdAt);
  const now = new Date();
  const diffMs = Math.max(0, now.getTime() - date.getTime());
  const diffMin = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMin < 1) return t('farmer.notifications.time.justNow');
  if (diffMin < 60) return t('farmer.notifications.time.minAgo', { count: String(diffMin) });
  if (diffHours < 24) return t('farmer.notifications.time.hoursAgo', { count: String(diffHours) });
  if (diffDays === 1) return t('farmer.notifications.section.yesterday');
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

const ICON_COLOURS: Record<FarmerNotificationIcon, { iconBg: string; iconColor: string }> = {
  cart: { iconBg: P.twAmber100, iconColor: P.twAmber600 },
  clipboard: { iconBg: P.sky100, iconColor: P.sky600 },
  warning: { iconBg: P.twRed100, iconColor: P.twRed600 },
  check: { iconBg: P.twGreen100, iconColor: P.twGreen600 },
  calendar: { iconBg: P.twOrange100, iconColor: P.twOrange600 },
};

export function NotificationsScreen({
  onBack,
  onOpenTarget,
  onOpenAnnouncements,
}: NotificationsScreenProps): React.JSX.Element {
  const [activeTab, setActiveTab] = useState<NotificationCategory>('all');
  const [readIds, setReadIds] = useState<Set<string>>(new Set());
  const [rawItems, setRawItems] = useState<ApiNotificationItem[]>([]);
  const [_unreadCount, setUnreadCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const fetchNotifications = useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await listNotifications({ limit: 50 });
      setRawItems(res.items);
      setUnreadCount(res.unreadCount);
    } catch (err) {
      console.warn('Failed to load notifications:', err);
      setError(t('farmer.notifications.error.message'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchNotifications();
  }, [fetchNotifications]);

  // Map raw API items to UI items with computed styling and categorization
  const notifications: UINotificationItem[] = useMemo(() => {
    return rawItems.map((item) => {
      const title = item.title?.trim() || t('farmer.notifications.title');
      const message = item.body;
      const event = farmerNotificationEvent(item.data);
      const category = farmerNotificationTab(event);
      const section = getSection(item.createdAt);
      const time = formatRelativeTime(item.createdAt);
      const isUnread = item.readAt === null && !readIds.has(item.id);
      const hasAction = farmerNotificationHasOfferAction(event);
      const actionLabel = hasAction ? t('farmer.notifications.reviewOffer') : undefined;
      const iconType = farmerNotificationIcon(event);
      const { iconBg, iconColor } = ICON_COLOURS[iconType];

      return {
        id: item.id,
        section,
        category,
        title,
        message,
        time,
        hasAction,
        actionLabel,
        isUnread,
        iconBg,
        iconColor,
        iconType,
        target: farmerNotificationTarget(event, item.data),
      };
    });
  }, [rawItems, readIds]);

  // Filter items by active tab
  const filteredNotifications = useMemo(() => {
    if (activeTab === 'all') return notifications;
    return notifications.filter((item) => item.category === activeTab);
  }, [activeTab, notifications]);

  // Tab counts
  const reminderCount = useMemo(
    () => notifications.filter((n) => n.category === 'reminders' && n.isUnread).length,
    [notifications],
  );
  const approvalCount = useMemo(
    () => notifications.filter((n) => n.category === 'approvals' && n.isUnread).length,
    [notifications],
  );
  const alertCount = useMemo(
    () => notifications.filter((n) => n.category === 'alerts' && n.isUnread).length,
    [notifications],
  );

  const totalUnread = useMemo(
    () => notifications.filter((n) => n.isUnread).length,
    [notifications],
  );

  const markAllAsRead = async () => {
    const unreadItems = notifications.filter((n) => n.isUnread);
    if (unreadItems.length === 0) return;

    // Optimistically mark all in state
    setReadIds((prev) => {
      const next = new Set(prev);
      unreadItems.forEach((n) => next.add(n.id));
      return next;
    });
    setUnreadCount(0);

    // One POST /notifications/read-all instead of one call per item (live check D-09).
    try {
      await markAllNotificationsAsRead();
    } catch (err) {
      console.warn('Failed to mark all notifications as read:', err);
      void fetchNotifications(true);
    }
  };

  const toggleItemRead = (item: UINotificationItem) => {
    if (item.isUnread) {
      setReadIds((prev) => new Set(prev).add(item.id));
      setUnreadCount((prev) => Math.max(0, prev - 1));
      void markNotificationAsRead(item.id).catch((err) => {
        console.warn('Failed to mark notification as read:', err);
      });
    }

    if (item.target !== null && onOpenTarget) {
      onOpenTarget(item.target);
    }
  };

  const sections: ('TODAY' | 'YESTERDAY' | 'EARLIER')[] = ['TODAY', 'YESTERDAY', 'EARLIER'];
  const sectionLabel = (section: 'TODAY' | 'YESTERDAY' | 'EARLIER'): string => {
    switch (section) {
      case 'TODAY':
        return t('farmer.notifications.section.today');
      case 'YESTERDAY':
        return t('farmer.notifications.section.yesterday');
      default:
        return t('farmer.notifications.section.earlier');
    }
  };

  const renderIcon = (type: UINotificationItem['iconType'], color: string) => {
    switch (type) {
      case 'cart':
        return <CartIcon color={color} />;
      case 'warning':
        return <AlertTriangleIcon color={color} />;
      case 'check':
        return <CheckmarkIcon color={color} />;
      case 'calendar':
        return <CalendarIcon color={color} />;
      case 'clipboard':
        return <ClipboardCheckIcon color={color} />;
      default:
        return <CheckmarkIcon color={color} />;
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScreenStatusBar barStyle="dark-content" backgroundColor={P.white} />

      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={onBack}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.common.back')}
        >
          <ChevronLeftIcon />
        </TouchableOpacity>

        <Text style={styles.headerTitle} numberOfLines={1}>
          {t('farmer.notifications.title')}
        </Text>

        <TouchableOpacity
          style={styles.markAllReadButton}
          onPress={markAllAsRead}
          disabled={totalUnread === 0}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel={t('farmer.notifications.markAllRead')}
        >
          <Text
            style={[styles.markAllReadText, totalUnread === 0 && styles.markAllReadDisabled]}
            numberOfLines={2}
          >
            {t('farmer.notifications.markAllRead')}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
      <View style={styles.tabsWrapper}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsContent}>
          {/* Tab: All */}
          <Pressable style={[styles.tabButton, activeTab === 'all' && styles.tabButtonActive]} onPress={() => setActiveTab('all')}>
            <Text style={[styles.tabText, activeTab === 'all' && styles.tabTextActive]}>{t('farmer.notifications.tab.all')}</Text>
            {activeTab === 'all' && <View style={styles.activeIndicator} />}
          </Pressable>

          {/* Tab: Reminders */}
          <Pressable style={[styles.tabButton, activeTab === 'reminders' && styles.tabButtonActive]} onPress={() => setActiveTab('reminders')}>
            <Text style={[styles.tabText, activeTab === 'reminders' && styles.tabTextActive]}>
              {t('farmer.notifications.tab.reminders')}
            </Text>
            {reminderCount > 0 && (
              <View style={styles.badgeGray}>
                <Text style={styles.badgeGrayText}>{reminderCount}</Text>
              </View>
            )}
            {activeTab === 'reminders' && <View style={styles.activeIndicator} />}
          </Pressable>

          {/* Tab: Approvals */}
          <Pressable style={[styles.tabButton, activeTab === 'approvals' && styles.tabButtonActive]} onPress={() => setActiveTab('approvals')}>
            <Text style={[styles.tabText, activeTab === 'approvals' && styles.tabTextActive]}>
              {t('farmer.notifications.tab.approvals')}
            </Text>
            {approvalCount > 0 && (
              <View style={styles.badgeGray}>
                <Text style={styles.badgeGrayText}>{approvalCount}</Text>
              </View>
            )}
            {activeTab === 'approvals' && <View style={styles.activeIndicator} />}
          </Pressable>

          {/* Tab: Alerts */}
          <Pressable style={[styles.tabButton, activeTab === 'alerts' && styles.tabButtonActive]} onPress={() => setActiveTab('alerts')}>
            <Text style={[styles.tabText, activeTab === 'alerts' && styles.tabTextActive]}>{t('farmer.notifications.tab.alerts')}</Text>
            {alertCount > 0 && (
              <View style={styles.badgeRed}>
                <Text style={styles.badgeRedText}>{alertCount}</Text>
              </View>
            )}
            {activeTab === 'alerts' && <View style={styles.activeIndicator} />}
          </Pressable>

          {/* Tab: Success */}
          <Pressable style={[styles.tabButton, activeTab === 'success' && styles.tabButtonActive]} onPress={() => setActiveTab('success')}>
            <Text style={[styles.tabText, activeTab === 'success' && styles.tabTextActive]}>{t('farmer.notifications.tab.success')}</Text>
            {activeTab === 'success' && <View style={styles.activeIndicator} />}
          </Pressable>
        </ScrollView>
      </View>

      {/* Content Area */}
      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.brandGreen} />
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorTitle}>{t('farmer.notifications.error.title')}</Text>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => fetchNotifications()} activeOpacity={0.8}>
            <Text style={styles.retryButtonText}>{t('farmer.common.retry')}</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => fetchNotifications(true)}
              colors={[colors.brandGreen]}
              tintColor={colors.brandGreen}
            />
          }
        >
          {onOpenAnnouncements !== undefined && (
            <TouchableOpacity
              style={styles.announcementsRow}
              onPress={onOpenAnnouncements}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.announcements.title')}
            >
              <Text style={styles.announcementsText}>{t('farmer.announcements.title')}</Text>
              <Text style={styles.announcementsChevron}>{t('farmer.announcements.open')}</Text>
            </TouchableOpacity>
          )}

          {sections.map((sectionName) => {
            const sectionItems = filteredNotifications.filter((n) => n.section === sectionName);
            if (sectionItems.length === 0) return null;

            return (
              <View key={sectionName} style={styles.sectionContainer}>
                <Text style={styles.sectionTitle}>{sectionLabel(sectionName)}</Text>
                {sectionItems.map((item) => {
                  const isUnread = item.isUnread;

                  return (
                    <TouchableOpacity
                      key={item.id}
                      activeOpacity={0.85}
                      onPress={() => toggleItemRead(item)}
                      style={[styles.card, isUnread ? styles.cardUnread : styles.cardRead]}
                    >
                      {/* Icon Column */}
                      <View style={[styles.iconContainer, { backgroundColor: item.iconBg }]}>
                        {renderIcon(item.iconType, item.iconColor)}
                      </View>

                      {/* Content Column */}
                      <View style={styles.contentColumn}>
                        <View style={styles.titleRow}>
                          <Text style={styles.itemTitle}>{item.title}</Text>
                          {isUnread && <View style={styles.unreadDot} />}
                        </View>

                        <Text style={styles.itemMessage}>{item.message}</Text>

                        {/* Action Link (e.g. Review offer >) */}
                        {item.actionLabel && (
                          <View style={styles.actionRow}>
                            <Text style={styles.actionLabel}>{item.actionLabel}</Text>
                          </View>
                        )}

                        {/* Timestamp */}
                        <Text style={styles.timestampText}>{item.time}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          })}

          {filteredNotifications.length === 0 && (
            <EmptyState
              variant="screen"
              iconName="notifications"
              title={t('farmer.notifications.empty.title')}
              message={t('farmer.notifications.empty.subtitle')}
            />
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: P.paleStoneBgAlt,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: P.white,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: P.twGray200,
    backgroundColor: P.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The title takes the free width and the action wraps to two lines, so a long
  // Tamil label never overlaps or clips the title (live check D-05).
  headerTitle: {
    flex: 1,
    fontSize: typography.title,
    fontWeight: '700',
    color: P.twGray900,
    marginHorizontal: spacing.md,
  },
  markAllReadButton: {
    flexShrink: 1,
    maxWidth: '40%',
  },
  markAllReadText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGreen700,
    textAlign: 'right',
  },
  announcementsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: P.white,
    borderRadius: spacing.lg,
    borderWidth: 1,
    borderColor: P.twGray200,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.lg,
  },
  announcementsText: {
    flex: 1,
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray900,
  },
  announcementsChevron: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGreen700,
    marginLeft: spacing.sm,
  },
  markAllReadDisabled: {
    color: P.twGray400,
  },
  tabsWrapper: {
    backgroundColor: P.white,
    borderBottomWidth: 1,
    borderBottomColor: P.borderGreyLight,
  },
  tabsContent: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 10,
    marginRight: 8,
    position: 'relative',
  },
  tabButtonActive: {},
  tabText: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.twGray500,
  },
  tabTextActive: {
    color: P.twGreen600,
    fontWeight: '700',
  },
  activeIndicator: {
    position: 'absolute',
    bottom: 0,
    left: 8,
    right: 8,
    height: 3,
    backgroundColor: P.twGreen600,
    borderRadius: 2,
  },
  badgeGray: {
    backgroundColor: P.twGray200,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 6,
  },
  badgeGrayText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twGray700,
  },
  badgeRed: {
    backgroundColor: P.twRed100,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 6,
  },
  badgeRedText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.twRed600,
  },
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  errorTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
    marginBottom: 6,
  },
  errorText: {
    fontSize: typography.body,
    color: P.twGray600,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: colors.brandGreen,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  retryButtonText: {
    color: P.white,
    fontSize: typography.body,
    fontWeight: '600',
  },
  listContent: {
    paddingBottom: 40,
  },
  sectionContainer: {
    marginTop: 16,
  },
  sectionTitle: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.stoneMuted,
    letterSpacing: 0.8,
    marginBottom: 8,
    marginHorizontal: 16,
  },
  card: {
    backgroundColor: P.white,
    borderRadius: 16,
    padding: 14,
    marginHorizontal: 16,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  cardUnread: {
    borderWidth: 1.5,
    borderColor: P.twGreen500,
  },
  cardRead: {
    borderWidth: 1,
    borderColor: P.twGray200,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  contentColumn: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
    flex: 1,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: P.twGreen600,
    marginLeft: 8,
  },
  itemMessage: {
    fontSize: typography.body,
    color: P.twGray600,
    lineHeight: 18,
    marginTop: 3,
  },
  actionRow: {
    marginTop: 5,
    alignSelf: 'flex-start',
  },
  actionLabel: {
    fontSize: typography.body,
    fontWeight: '600',
    color: P.coralRed,
  },
  timestampText: {
    fontSize: typography.bodySmall,
    color: P.twGray400,
    marginTop: 6,
  },
});
