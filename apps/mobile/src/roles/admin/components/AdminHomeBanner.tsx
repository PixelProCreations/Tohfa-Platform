/**
 * Unified top brand header banner shared by all five Admin Home dashboards.
 *
 * Keeps identical spacing, typography, IST date line, notification bell, and
 * profile action across all admin roles while letting each role pass its own
 * icon, title, and optional sub-strip (warehouse switcher / assigned hub pill /
 * switch-role trigger).
 */
import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { adminColors, adminOverlay, adminRadius, adminShadow, adminSpacing, adminType } from '../theme';

function BannerSearchIcon({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={adminColors.muted} strokeWidth="2" />
      <Line x1="21" y1="21" x2="16.65" y2="16.65" stroke={adminColors.muted} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function BannerFilterIcon({ size = 16 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="4" y1="7" x2="20" y2="7" stroke={adminColors.brand} strokeWidth="2" strokeLinecap="round" />
      <Line x1="4" y1="17" x2="20" y2="17" stroke={adminColors.brand} strokeWidth="2" strokeLinecap="round" />
      <Circle cx="15" cy="7" r="2.2" fill={adminColors.card} stroke={adminColors.brand} strokeWidth="1.8" />
      <Circle cx="9" cy="17" r="2.2" fill={adminColors.card} stroke={adminColors.brand} strokeWidth="1.8" />
    </Svg>
  );
}

function BannerClearIcon({ size = 14 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Line x1="18" y1="6" x2="6" y2="18" stroke={adminColors.muted} strokeWidth="2" strokeLinecap="round" />
      <Line x1="6" y1="6" x2="18" y2="18" stroke={adminColors.muted} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

function BannerBellIcon({ size = 19 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"
        stroke={adminColors.onBrand}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function BannerProfileIcon({ size = 19 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"
        stroke={adminColors.onBrand}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx="12" cy="7" r="4" stroke={adminColors.onBrand} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export interface AdminHeaderSearchResult {
  id: string;
  title: string;
  subtitle?: string | undefined;
  onPress: () => void;
}

export interface AdminHomeBannerProps {
  title: string;
  dateText: string;
  icon?: React.ReactNode | undefined;
  unreadBadgeText?: string | null | undefined;
  showUnreadDot?: boolean | undefined;
  onPressNotifications?: (() => void) | undefined;
  onPressProfile?: (() => void) | undefined;
  notificationsTestID?: string | undefined;
  profileTestID?: string | undefined;
  unreadDotTestID?: string | undefined;
  notificationsAccessibilityLabel?: string | undefined;
  profileAccessibilityLabel?: string | undefined;
  searchQuery?: string | undefined;
  onChangeSearchQuery?: ((next: string) => void) | undefined;
  searchPlaceholder?: string | undefined;
  searchTestID?: string | undefined;
  onOpenSearchFilter?: (() => void) | undefined;
  searchFilterTestID?: string | undefined;
  searchFilterAccessibilityLabel?: string | undefined;
  searchTrailing?: React.ReactNode | undefined;
  searchResults?: readonly AdminHeaderSearchResult[] | undefined;
  children?: React.ReactNode | undefined;
}

export function AdminHomeBanner({
  title,
  dateText,
  icon,
  unreadBadgeText,
  showUnreadDot,
  onPressNotifications,
  onPressProfile,
  notificationsTestID,
  profileTestID,
  unreadDotTestID,
  notificationsAccessibilityLabel = 'Notifications',
  profileAccessibilityLabel = 'Admin Profile',
  searchQuery = '',
  onChangeSearchQuery,
  searchPlaceholder,
  searchTestID = 'home.search.input',
  onOpenSearchFilter,
  searchFilterTestID = 'home.search.filter',
  searchFilterAccessibilityLabel = 'Filter',
  searchTrailing,
  searchResults,
  children,
}: AdminHomeBannerProps) {
  const showResults =
    onChangeSearchQuery !== undefined &&
    searchQuery.trim().length > 0 &&
    searchResults !== undefined &&
    searchResults.length > 0;
  return (
    <View style={styles.banner}>
      <View style={styles.topRow}>
        <View style={styles.leftCol}>
          <View style={styles.titleRow}>
            {icon}
            <Text style={styles.titleText} numberOfLines={1}>
              {title}
            </Text>
          </View>
          <Text style={styles.dateText} numberOfLines={1}>
            {dateText}
          </Text>
        </View>

        {onPressNotifications || onPressProfile ? (
          <View style={styles.actionsRow}>
            {onPressNotifications ? (
              <TouchableOpacity
                testID={notificationsTestID}
                style={styles.iconBtn}
                onPress={onPressNotifications}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={notificationsAccessibilityLabel}
              >
                <BannerBellIcon />
                {unreadBadgeText ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{unreadBadgeText}</Text>
                  </View>
                ) : showUnreadDot ? (
                  <View testID={unreadDotTestID} style={styles.dot} />
                ) : null}
              </TouchableOpacity>
            ) : null}

            {onPressProfile ? (
              <TouchableOpacity
                testID={profileTestID}
                style={styles.iconBtn}
                onPress={onPressProfile}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={profileAccessibilityLabel}
              >
                <BannerProfileIcon />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>

      {onChangeSearchQuery !== undefined ? (
        <View style={styles.searchSection}>
          <View style={styles.searchRow}>
            <View style={styles.searchBar}>
              <View style={styles.searchLeadingIcon}>
                <BannerSearchIcon />
              </View>
              <TextInput
                testID={searchTestID}
                style={styles.searchInput}
                placeholder={searchPlaceholder}
                placeholderTextColor={adminColors.placeholder}
                value={searchQuery}
                onChangeText={onChangeSearchQuery}
                accessibilityLabel={searchPlaceholder}
                returnKeyType="search"
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity
                  style={styles.searchActionBtn}
                  onPress={() => onChangeSearchQuery('')}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  testID="home.search.clear"
                >
                  <BannerClearIcon />
                </TouchableOpacity>
              ) : null}
              {onOpenSearchFilter ? (
                <TouchableOpacity
                  testID={searchFilterTestID}
                  style={styles.searchActionBtn}
                  onPress={onOpenSearchFilter}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={searchFilterAccessibilityLabel}
                >
                  <BannerFilterIcon />
                </TouchableOpacity>
              ) : null}
            </View>
            {searchTrailing}
          </View>

          {showResults ? (
            <View style={styles.resultsCard} testID="home.search.results">
              {searchResults.slice(0, 6).map((item, idx) => (
                <TouchableOpacity
                  key={item.id}
                  testID={`home.search.result.${item.id}`}
                  style={[styles.resultRow, idx > 0 && styles.resultRowDivider]}
                  onPress={item.onPress}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                >
                  <Text style={styles.resultTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  {item.subtitle ? (
                    <Text style={styles.resultSubtitle} numberOfLines={1}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      {children ? <View style={styles.extraSlot}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: adminColors.brand,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md,
    paddingBottom: adminSpacing.lg,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  leftCol: {
    flex: 1,
    justifyContent: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  titleText: {
    ...adminType.title,
    color: adminColors.onBrand,
    fontWeight: '800',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  dateText: {
    ...adminType.rowMeta,
    color: adminColors.onBrand,
    opacity: 0.9,
    fontWeight: '500',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  iconBtn: {
    width: adminSpacing.xl + adminSpacing.md,
    height: adminSpacing.xl + adminSpacing.md,
    borderRadius: adminRadius.full,
    backgroundColor: adminOverlay.whitePill,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dot: {
    position: 'absolute',
    top: adminSpacing.xs,
    right: adminSpacing.xs,
    width: adminSpacing.sm,
    height: adminSpacing.sm,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.danger.text,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: adminColors.platform.error,
    borderRadius: adminRadius.full,
    minWidth: adminSpacing.md,
    height: adminSpacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: adminSpacing.xs,
    borderWidth: 1.5,
    borderColor: adminColors.onBrand,
  },
  badgeText: {
    ...adminType.caption,
    color: adminColors.onBrand,
    fontWeight: '800',
  },
  extraSlot: {
    marginTop: adminSpacing.smMd,
  },
  searchSection: {
    marginTop: adminSpacing.md,
    gap: adminSpacing.xs,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.md,
    height: adminSpacing.xxl + adminSpacing.smMd,
    gap: adminSpacing.xsSm,
    ...adminShadow.sm,
  },
  searchLeadingIcon: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchActionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: adminSpacing.xs,
  },
  searchInput: {
    flex: 1,
    ...adminType.body,
    lineHeight: undefined,
    color: adminColors.ink,
    height: '100%',
    paddingVertical: 0,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  resultsCard: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs,
    borderWidth: 1,
    borderColor: adminColors.border,
    ...adminShadow.md,
  },
  resultRow: {
    paddingVertical: adminSpacing.sm,
  },
  resultRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: adminColors.border,
  },
  resultTitle: {
    ...adminType.rowTitle,
    color: adminColors.ink,
  },
  resultSubtitle: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 2,
  },
});
