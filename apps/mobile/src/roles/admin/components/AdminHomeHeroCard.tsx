/**
 * Shared operational hero card for all five Admin role Home dashboards.
 *
 * Unifies:
 *  - time-of-day IST phase accent (morning / afternoon / evening)
 *  - dynamic greeting + role pill (when not already in the header banner)
 *  - operational phase tagline + phase chip
 *  - expandable interactive <AdminWeatherStrip> with optional hub switcher
 *  - optional last-updated timestamp + refresh button
 */
import React from 'react';
import * as RN from 'react-native';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../theme';
import { AdminWeatherStrip, type AdminWeatherHubOption } from './AdminWeatherStrip';
import type { AdminWeatherCondition, AdminWeatherHourlySlot } from '../api/weather';

export type AdminHeroDayPhase = 'morning' | 'afternoon' | 'evening';

export interface AdminHeroWeatherProps {
  condition?: AdminWeatherCondition | undefined;
  summaryText: string;
  temperatureText?: string | undefined;
  conditionText?: string | undefined;
  hubText?: string | undefined;
  feelsLikeText?: string | undefined;
  humidityText?: string | undefined;
  windText?: string | undefined;
  rangeText?: string | undefined;
  forecastTitle?: string | undefined;
  detailsLabel?: string | undefined;
  hideDetailsLabel?: string | undefined;
  refreshLabel?: string | undefined;
  hourly?: readonly AdminWeatherHourlySlot[] | undefined;
  alertText?: string | null | undefined;
}

export interface AdminHomeHeroCardProps {
  phase: AdminHeroDayPhase;
  phaseLabel?: string | undefined;
  greeting?: string | undefined;
  scopeLabel?: string | undefined;
  subtitle?: string | undefined;
  weather: AdminHeroWeatherProps;
  hubs?: readonly AdminWeatherHubOption[] | undefined;
  activeHubId?: string | undefined;
  onSelectHub?: ((hubId: string) => void) | undefined;
  onRefreshWeather?: (() => void) | undefined;
  isWeatherRefreshing?: boolean | undefined;
  lastUpdatedText?: string | undefined;
  onRefresh?: (() => void) | undefined;
  isRefreshing?: boolean | undefined;
  refreshAccessibilityLabel?: string | undefined;
  refreshTestID?: string | undefined;
  weatherTestID?: string | undefined;
  style?: StyleProp<ViewStyle> | undefined;
}

const RN_ACTIVITY_INDICATOR = 'ActivityIndicator' in RN ? RN.ActivityIndicator : undefined;

function phaseTokens(phase: AdminHeroDayPhase) {
  if (phase === 'morning') {
    return {
      pillBg: adminColors.warning.bg,
      pillText: adminColors.warning.text,
      pillBorder: adminColors.warning.border,
    };
  }
  if (phase === 'evening') {
    return {
      pillBg: adminColors.info.bg,
      pillText: adminColors.info.text,
      pillBorder: adminColors.info.border,
    };
  }
  return {
    pillBg: adminColors.brandTint,
    pillText: adminColors.brandDeep,
    pillBorder: adminColors.brandSoft.border,
  };
}

function HeroRefreshIcon({ size = 16, color = adminColors.brandDeep }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M23 4v6h-6M1 20v-6h6"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"
        stroke={color}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function AdminHomeHeroCard({
  phase,
  phaseLabel,
  greeting,
  scopeLabel,
  subtitle,
  weather,
  hubs,
  activeHubId,
  onSelectHub,
  onRefreshWeather,
  isWeatherRefreshing,
  lastUpdatedText,
  onRefresh,
  isRefreshing = false,
  refreshAccessibilityLabel,
  refreshTestID,
  weatherTestID,
  style,
}: AdminHomeHeroCardProps) {
  const palette = phaseTokens(phase);
  const heroRefreshAction = onRefresh ?? onRefreshWeather;
  const busy = isRefreshing || Boolean(isWeatherRefreshing);

  return (
    <View style={[styles.card, style]}>
      {greeting || phaseLabel ? (
        <View style={styles.topRow}>
          {greeting ? (
            <Text style={styles.greetingTitle} numberOfLines={2}>
              {greeting}
            </Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {phaseLabel ? (
            <View style={[styles.phasePill, { backgroundColor: palette.pillBg, borderColor: palette.pillBorder }]}>
              <Text style={[styles.phasePillText, { color: palette.pillText }]}>{phaseLabel}</Text>
            </View>
          ) : null}
        </View>
      ) : null}

      {subtitle || scopeLabel ? (
        <View style={styles.subtitleRow}>
          {subtitle ? (
            <Text style={styles.subtitleText} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
          {scopeLabel ? (
            <Text style={styles.scopeText} numberOfLines={1}>
              {scopeLabel}
            </Text>
          ) : null}
        </View>
      ) : null}

      <AdminWeatherStrip
        condition={weather.condition}
        summaryText={weather.summaryText}
        temperatureText={weather.temperatureText}
        conditionText={weather.conditionText}
        hubText={weather.hubText}
        feelsLikeText={weather.feelsLikeText}
        humidityText={weather.humidityText}
        windText={weather.windText}
        rangeText={weather.rangeText}
        forecastTitle={weather.forecastTitle}
        detailsLabel={weather.detailsLabel}
        hideDetailsLabel={weather.hideDetailsLabel}
        refreshLabel={weather.refreshLabel}
        hourly={weather.hourly}
        alertText={weather.alertText}
        hubs={hubs}
        activeHubId={activeHubId}
        onSelectHub={onSelectHub}
        onRefreshWeather={heroRefreshAction ? undefined : onRefreshWeather}
        isRefreshing={isWeatherRefreshing ?? isRefreshing}
        testID={weatherTestID}
      />

      {lastUpdatedText || heroRefreshAction ? (
        <View style={styles.bottomRow}>
          {lastUpdatedText ? <Text style={styles.lastUpdatedText}>{lastUpdatedText}</Text> : <View />}
          {heroRefreshAction ? (
            <TouchableOpacity
              testID={refreshTestID}
              style={[styles.refreshButton, busy && styles.refreshButtonBusy]}
              onPress={heroRefreshAction}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={refreshAccessibilityLabel ?? weather.refreshLabel}
            >
              {busy && RN_ACTIVITY_INDICATOR ? (
                <RN_ACTIVITY_INDICATOR size="small" color={adminColors.brandDeep} />
              ) : (
                <HeroRefreshIcon />
              )}
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.lg,
    paddingTop: adminSpacing.md + 2,
    paddingBottom: adminSpacing.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    marginBottom: adminSpacing.md,
    ...adminShadow.sm,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: adminSpacing.xs,
    gap: adminSpacing.sm,
  },
  greetingTitle: {
    ...adminType.title,
    color: adminColors.ink,
    fontWeight: '800',
    flex: 1,
  },
  roleBadgePill: {
    backgroundColor: adminColors.brand,
    borderRadius: adminRadius.full,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.xs + 1,
    flexShrink: 0,
    alignSelf: 'center',
  },
  roleBadgeText: {
    ...adminType.caption,
    color: adminColors.onBrand,
    fontWeight: '700',
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
    marginBottom: adminSpacing.xs,
  },
  subtitleText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
    flex: 1,
  },
  scopeText: {
    ...adminType.caption,
    color: adminColors.brandDeep,
    fontWeight: '700',
    flexShrink: 0,
  },
  phasePill: {
    borderRadius: adminRadius.full,
    borderWidth: 1,
    paddingHorizontal: adminSpacing.xs + 4,
    paddingVertical: 2,
    flexShrink: 0,
  },
  phasePillText: {
    ...adminType.caption,
    fontWeight: '700',
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: adminSpacing.xs,
  },
  lastUpdatedText: {
    ...adminType.rowMeta,
    color: adminColors.muted,
  },
  refreshButton: {
    width: adminSpacing.xxl,
    height: adminSpacing.xxl,
    borderRadius: adminRadius.xs,
    backgroundColor: adminColors.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshButtonBusy: {
    opacity: 0.7,
  },
});
