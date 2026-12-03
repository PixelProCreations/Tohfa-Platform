/**
 * Interactive dark-glass regional atmospheric telemetry card & forecast drawer
 * shared across all five Admin Home dashboards.
 *
 * Always visible when live data is available:
 *  - Large display temperature + glowing animated weather emblem
 *  - Live pulsing beacon dot + condition + hub & daily Low/High range
 *  - Real IST daylight progression horizon arc (06:00 -> 20:00 IST)
 *  - Compact 3-tile telemetry strip (Feels like / Humidity / Wind)
 *  - Operational frost / heavy rain / high humidity alert badge (when active)
 *
 * Expandable drawer (`Forecast` toggle):
 *  - Multi-hub selector pills (when provided, e.g. Super Admin HQ / branches)
 *  - Interactive 4-slot hourly temperature bar + tappable forecast cards
 *  - Manual weather refresh action
 */
import React, { useEffect, useRef, useState } from 'react';
import * as RN from 'react-native';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';
import { tokens } from '@tohfa/design-tokens';
import type { AdminWeatherCondition, AdminWeatherHourlySlot } from '../api/weather';
import { adminColors, adminRadius, adminShadow, adminSpacing, adminType } from '../theme';
import { istHour } from '../utils/datetime';

export interface AdminWeatherHubOption {
  id: string;
  label: string;
}

export interface AdminWeatherStripProps {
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
  hubs?: readonly AdminWeatherHubOption[] | undefined;
  activeHubId?: string | undefined;
  onSelectHub?: ((hubId: string) => void) | undefined;
  onRefreshWeather?: (() => void) | undefined;
  isRefreshing?: boolean | undefined;
  style?: StyleProp<ViewStyle> | undefined;
  testID?: string | undefined;
}

const RN_ANIMATED = 'Animated' in RN ? RN.Animated : undefined;
const HAS_ANIMATED = typeof RN_ANIMATED?.Value === 'function' && typeof RN_ANIMATED?.loop === 'function';
const RN_ACTIVITY_INDICATOR = 'ActivityIndicator' in RN ? RN.ActivityIndicator : undefined;

function renderWeatherSpinner(color: string) {
  if (RN_ACTIVITY_INDICATOR) {
    const Indicator = RN_ACTIVITY_INDICATOR;
    return <Indicator size="small" color={color} />;
  }
  return <View style={[styles.spinnerDot, { borderColor: color }]} />;
}

function WeatherRefreshGlyph({ color, size = 14 }: { color: string; size?: number }) {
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

function isRainy(condition: AdminWeatherCondition | undefined): boolean {
  return condition === 'LIGHT_RAIN' || condition === 'RAIN' || condition === 'THUNDERSTORM';
}

function WeatherGlyph({
  condition,
  color,
  size = 24,
}: {
  condition: AdminWeatherCondition | undefined;
  color: string;
  size?: number;
}) {
  if (isRainy(condition)) {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M17.5 15a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.2 8.2 3.5 3.5 0 0 0 6.5 15h11z"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Line x1="9" y1="18" x2="8" y2="21" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <Line x1="13" y1="18" x2="12" y2="21" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <Line x1="17" y1="18" x2="16" y2="21" stroke={color} strokeWidth="2" strokeLinecap="round" />
      </Svg>
    );
  }
  if (condition === 'CLOUDY' || condition === 'FOG') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M17.5 17a4 4 0 0 0 .5-7.97A5.5 5.5 0 0 0 7.2 10.2 3.5 3.5 0 0 0 6.5 17h11z"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (condition === 'PARTLY_CLOUDY') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx="9" cy="9" r="3.5" stroke={color} strokeWidth="1.9" />
        <Line x1="9" y1="3" x2="9" y2="4.2" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
        <Line x1="3" y1="9" x2="4.2" y2="9" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
        <Line x1="4.8" y1="4.8" x2="5.7" y2="5.7" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
        <Path
          d="M18 18a3.5 3.5 0 0 0 .4-6.97A4.8 4.8 0 0 0 9 12.2a3 3 0 0 0-.5 5.8H18z"
          stroke={color}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (condition === 'CLEAR_NIGHT') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="4.2" stroke={color} strokeWidth="2" />
      <Line x1="12" y1="2" x2="12" y2="4.2" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="12" y1="19.8" x2="12" y2="22" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="4.93" y1="4.93" x2="6.49" y2="6.49" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="17.51" y1="17.51" x2="19.07" y2="19.07" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="2" y1="12" x2="4.2" y2="12" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="19.8" y1="12" x2="22" y2="12" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="4.93" y1="19.07" x2="6.49" y2="17.51" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Line x1="17.51" y1="6.49" x2="19.07" y2="4.93" stroke={color} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  );
}

/** Smoothly maps current IST hour (06:00 -> 20:00) to quadratic arc coordinates. */
function daylightMarkerPoint(now: Date): { x: number; y: number } {
  const hour = istHour(now) + now.getUTCMinutes() / 60;
  const clamped = Math.max(0, Math.min(1, (hour - 6) / 14));
  const x0 = 6;
  const y0 = 24;
  const x1 = 44;
  const y1 = 2;
  const x2 = 82;
  const y2 = 24;
  const omt = 1 - clamped;
  const x = omt * omt * x0 + 2 * omt * clamped * x1 + clamped * clamped * x2;
  const y = omt * omt * y0 + 2 * omt * clamped * y1 + clamped * clamped * y2;
  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
}

function DaylightArcSvg({ accentColor, trackColor }: { accentColor: string; trackColor: string }) {
  const marker = daylightMarkerPoint(new Date());
  return (
    <Svg width={88} height={28} viewBox="0 0 88 28" fill="none">
      <Path d="M 6 24 Q 44 2 82 24" stroke={trackColor} strokeWidth="1.6" strokeDasharray="3 3" />
      <Line x1="4" y1="24" x2="84" y2="24" stroke={trackColor} strokeWidth="1" />
      <Circle cx={marker.x} cy={marker.y} r="4.5" fill={accentColor} opacity={0.28} />
      <Circle cx={marker.x} cy={marker.y} r="2.7" fill={accentColor} />
    </Svg>
  );
}

function LiveBeaconDot({ active, color }: { active: boolean; color: string }) {
  const pulse = useRef(HAS_ANIMATED && RN_ANIMATED ? new RN_ANIMATED.Value(1) : null);

  useEffect(() => {
    if (!HAS_ANIMATED || !RN_ANIMATED || !pulse.current || !active) return;
    const anim = RN_ANIMATED.loop(
      RN_ANIMATED.sequence([
        RN_ANIMATED.timing(pulse.current, { toValue: 0.3, duration: 950, useNativeDriver: false }),
        RN_ANIMATED.timing(pulse.current, { toValue: 1, duration: 950, useNativeDriver: false }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [active]);

  if (!HAS_ANIMATED || !RN_ANIMATED || !pulse.current) {
    return <View style={[styles.liveDot, { backgroundColor: color }]} />;
  }
  const AnimatedView = RN_ANIMATED.View;
  return <AnimatedView style={[styles.liveDot, { backgroundColor: color, opacity: pulse.current }]} />;
}

export function AdminWeatherStrip({
  condition,
  summaryText,
  temperatureText,
  conditionText,
  hubText,
  feelsLikeText,
  humidityText,
  windText,
  rangeText,
  forecastTitle,
  detailsLabel,
  hideDetailsLabel,
  refreshLabel,
  hourly,
  alertText,
  hubs,
  activeHubId,
  onSelectHub,
  onRefreshWeather,
  isRefreshing = false,
  style,
  testID,
}: AdminWeatherStripProps) {
  const [expanded, setExpanded] = useState(false);
  const [selectedSlotAt, setSelectedSlotAt] = useState<string | null>(null);
  const rainy = isRainy(condition);
  const cardBg = adminColors.brandTint;
  const inkColor = adminColors.brandDeep;
  const subInkColor = adminColors.muted;
  const accentColor = rainy ? adminColors.info.text : adminColors.brand;
  const borderColor = adminColors.brandSoft.border;
  const trackColor = adminColors.dashboard.attentionBorder;
  const hasLiveData = condition !== undefined;
  const canExpand = hasLiveData || (hubs !== undefined && hubs.length > 0);
  const toggleText = expanded ? hideDetailsLabel : detailsLabel;
  const canPressStrip = canExpand || Boolean(onRefreshWeather);

  const triggerRefresh = () => {
    if (!onRefreshWeather || isRefreshing) return;
    setSelectedSlotAt(null);
    onRefreshWeather();
  };

  const selectedSlot = selectedSlotAt ? hourly?.find((s) => s.at === selectedSlotAt) : undefined;
  const activeCondition = selectedSlot?.condition ?? condition;
  const activeTempText = selectedSlot ? `${selectedSlot.temperatureC}°C` : temperatureText;

  // Scale hourly bar heights smoothly between minimum and maximum forecasted slot temperatures.
  const slotTemps = hourly?.map((h) => h.temperatureC) ?? [];
  const minSlotTemp = slotTemps.length > 0 ? Math.min(...slotTemps) : 0;
  const maxSlotTemp = slotTemps.length > 0 ? Math.max(...slotTemps) : 0;
  const tempSpan = Math.max(1, maxSlotTemp - minSlotTemp);

  return (
    <View style={[styles.card, { backgroundColor: cardBg }, style]} testID={testID}>
      <TouchableOpacity
        style={styles.topSection}
        onPress={() => {
          if (canExpand) {
            setExpanded((prev) => !prev);
          } else {
            triggerRefresh();
          }
        }}
        activeOpacity={canPressStrip ? 0.8 : 1}
        disabled={!canPressStrip}
        accessibilityRole={canPressStrip ? 'button' : undefined}
        accessibilityState={canExpand ? { expanded } : undefined}
        testID={testID ? `${testID}.toggle` : undefined}
      >
        <View style={styles.heroRow}>
          <View style={styles.leftHero}>
            <View style={styles.emblemWrap}>
              {isRefreshing ? (
                renderWeatherSpinner(accentColor)
              ) : (
                <WeatherGlyph condition={activeCondition} color={accentColor} size={26} />
              )}
            </View>

            <View style={styles.tempCol}>
              {activeTempText && conditionText ? (
                <>
                  <View style={styles.tempHeadlineRow}>
                    <Text style={[styles.tempBig, { color: inkColor }]}>{activeTempText}</Text>
                    <View style={styles.conditionMetaCol}>
                      <View style={styles.liveRow}>
                        <LiveBeaconDot active={hasLiveData} color={accentColor} />
                        <Text style={[styles.conditionHeadline, { color: inkColor }]} numberOfLines={1}>
                          {selectedSlot ? selectedSlot.timeLabel : conditionText}
                        </Text>
                      </View>
                      {hubText ? (
                        <Text style={[styles.hubSubtext, { color: subInkColor }]} numberOfLines={1}>
                          {rangeText ? `${hubText} · ${rangeText}` : hubText}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                </>
              ) : (
                <View style={styles.fallbackWrap}>
                  <Text style={[styles.summaryFallbackText, { color: inkColor }]} numberOfLines={1}>
                    {summaryText}
                  </Text>
                  {hubText ? (
                    <Text style={[styles.hubSubtext, { color: subInkColor }]} numberOfLines={1}>
                      {hubText}
                    </Text>
                  ) : null}
                </View>
              )}
            </View>
          </View>

          <View style={styles.rightCol}>
            {canExpand && toggleText ? (
              <View style={[styles.expandChip, { borderColor }]}>
                <Text style={[styles.expandChipText, { color: inkColor }]}>{toggleText}</Text>
              </View>
            ) : null}
            {hasLiveData ? <DaylightArcSvg accentColor={accentColor} trackColor={trackColor} /> : null}
          </View>
        </View>

        {hasLiveData && (feelsLikeText || humidityText || windText || alertText) ? (
          <View style={styles.telemetryBar}>
            {feelsLikeText ? (
              <View style={styles.telemetryChip}>
                <Text style={styles.telemetryText} numberOfLines={1}>
                  {feelsLikeText}
                </Text>
              </View>
            ) : null}
            {humidityText ? (
              <View style={styles.telemetryChip}>
                <Text style={styles.telemetryText} numberOfLines={1}>
                  {humidityText}
                </Text>
              </View>
            ) : null}
            {windText ? (
              <View style={styles.telemetryChip}>
                <Text style={styles.telemetryText} numberOfLines={1}>
                  {windText}
                </Text>
              </View>
            ) : null}
            {alertText ? (
              <View style={styles.alertBadge}>
                <Text style={styles.alertText} numberOfLines={1}>
                  {alertText}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </TouchableOpacity>

      {expanded ? (
        <View style={[styles.drawer, { borderTopColor: borderColor }]} testID={testID ? `${testID}.drawer` : undefined}>
          {hubs && hubs.length > 0 && onSelectHub ? (
            <View style={styles.hubRow}>
              {hubs.map((hub) => {
                const active = hub.id === activeHubId;
                return (
                  <TouchableOpacity
                    key={hub.id}
                    style={[styles.hubPill, active && styles.hubPillActive]}
                    onPress={() => {
                      setSelectedSlotAt(null);
                      onSelectHub(hub.id);
                    }}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    testID={testID ? `${testID}.hub.${hub.id}` : undefined}
                  >
                    <Text style={[styles.hubPillText, active && styles.hubPillTextActive]} numberOfLines={1}>
                      {hub.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          {hourly && hourly.length > 0 ? (
            <View style={styles.forecastSection}>
              {forecastTitle ? <Text style={[styles.forecastTitle, { color: inkColor }]}>{forecastTitle}</Text> : null}
              <View style={styles.hourlyGrid}>
                {hourly.map((slot) => {
                  const selected = selectedSlotAt === slot.at;
                  const ratio = (slot.temperatureC - minSlotTemp) / tempSpan;
                  const barHeight = Math.round(8 + ratio * 16);
                  return (
                    <TouchableOpacity
                      key={slot.at}
                      style={[
                        styles.hourlyCard,
                        selected && { borderColor: accentColor, backgroundColor: adminColors.brandTint },
                      ]}
                      onPress={() => setSelectedSlotAt((prev) => (prev === slot.at ? null : slot.at))}
                      activeOpacity={0.78}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text style={styles.hourlyTime} numberOfLines={1}>
                        {slot.timeLabel}
                      </Text>
                      <WeatherGlyph condition={slot.condition} color={selected ? accentColor : inkColor} size={15} />
                      <View style={styles.hourlyBarTrack}>
                        <View
                          style={[
                            styles.hourlyBarFill,
                            { height: barHeight, backgroundColor: selected ? accentColor : trackColor },
                          ]}
                        />
                      </View>
                      <Text style={[styles.hourlyTemp, { color: selected ? accentColor : inkColor }]}>
                        {`${slot.temperatureC}°`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : null}

          {onRefreshWeather && refreshLabel ? (
            <TouchableOpacity
              testID={testID ? `${testID}.refreshDrawer` : undefined}
              style={[styles.refreshRowBtn, { borderColor }, isRefreshing && styles.inlineRefreshBtnDisabled]}
              onPress={triggerRefresh}
              disabled={isRefreshing}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={refreshLabel}
            >
              {isRefreshing ? renderWeatherSpinner(inkColor) : <WeatherRefreshGlyph color={inkColor} size={13} />}
              <Text style={[styles.refreshRowText, { color: inkColor }]}>{refreshLabel}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: adminColors.brandTint,
    borderRadius: adminRadius.xl,
    paddingHorizontal: adminSpacing.md,
    paddingVertical: adminSpacing.smMd,
    marginTop: adminSpacing.xs + 2,
    marginBottom: adminSpacing.xs + 2,
  },
  topSection: {
    gap: adminSpacing.sm,
  },
  heroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: adminSpacing.sm,
  },
  inlineRefreshBtnDisabled: {
    opacity: 0.65,
  },
  spinnerDot: {
    width: 12,
    height: 12,
    borderRadius: adminRadius.full,
    borderWidth: 2,
    opacity: 0.7,
  },
  leftHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.smMd,
    flex: 1,
  },
  emblemWrap: {
    width: 48,
    height: 48,
    borderRadius: adminRadius.full,
    backgroundColor: adminColors.card,
    alignItems: 'center',
    justifyContent: 'center',
    ...adminShadow.sm,
  },
  tempCol: {
    flex: 1,
  },
  tempHeadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: adminSpacing.sm,
  },
  tempBig: {
    fontSize: tokens.typeStyle.h1.size,
    lineHeight: tokens.typeStyle.h1.lineHeight,
    fontWeight: '800',
    color: adminColors.brandDeep,
    letterSpacing: -0.6,
  },
  conditionMetaCol: {
    flex: 1,
    justifyContent: 'center',
  },
  liveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: adminRadius.full,
  },
  conditionHeadline: {
    ...adminType.rowTitle,
    color: adminColors.brandDeep,
    fontWeight: '700',
    flexShrink: 1,
  },
  hubSubtext: {
    ...adminType.caption,
    color: adminColors.muted,
    marginTop: 2,
  },
  fallbackWrap: {
    justifyContent: 'center',
  },
  summaryFallbackText: {
    ...adminType.body,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  rightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 4,
    flexShrink: 0,
  },
  expandChip: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.smMd,
    paddingVertical: 3,
  },
  expandChipText: {
    ...adminType.caption,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  telemetryBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.xs,
  },
  telemetryChip: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 4,
  },
  telemetryText: {
    ...adminType.caption,
    color: adminColors.ink,
    fontWeight: '600',
  },
  alertBadge: {
    backgroundColor: adminColors.warning.bg,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.warning.border,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 4,
  },
  alertText: {
    ...adminType.caption,
    color: adminColors.warning.text,
    fontWeight: '800',
  },
  drawer: {
    marginTop: adminSpacing.sm,
    paddingTop: adminSpacing.sm,
    borderTopWidth: 1,
    borderTopColor: adminColors.border,
    gap: adminSpacing.sm,
  },
  hubRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: adminSpacing.xs,
  },
  hubPill: {
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingHorizontal: adminSpacing.sm,
    paddingVertical: 4,
  },
  hubPillActive: {
    backgroundColor: adminColors.brand,
    borderColor: adminColors.brand,
  },
  hubPillText: {
    ...adminType.caption,
    color: adminColors.ink,
    fontWeight: '600',
  },
  hubPillTextActive: {
    color: adminColors.onBrand,
    fontWeight: '800',
  },
  forecastSection: {
    gap: adminSpacing.xs,
  },
  forecastTitle: {
    ...adminType.caption,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
  hourlyGrid: {
    flexDirection: 'row',
    gap: adminSpacing.xs,
  },
  hourlyCard: {
    flex: 1,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.md,
    borderWidth: 1,
    borderColor: adminColors.border,
    paddingVertical: adminSpacing.xs + 2,
    paddingHorizontal: adminSpacing.xs,
    alignItems: 'center',
    gap: 4,
  },
  hourlyTime: {
    ...adminType.caption,
    color: adminColors.muted,
  },
  hourlyBarTrack: {
    height: 24,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  hourlyBarFill: {
    width: 6,
    borderRadius: adminRadius.full,
  },
  hourlyTemp: {
    ...adminType.rowMeta,
    color: adminColors.brandDeep,
    fontWeight: '800',
  },
  refreshRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-end',
    gap: 5,
    backgroundColor: adminColors.card,
    borderRadius: adminRadius.full,
    borderWidth: 1,
    paddingVertical: 4,
    paddingHorizontal: adminSpacing.sm,
  },
  refreshRowText: {
    ...adminType.caption,
    color: adminColors.brandDeep,
    fontWeight: '700',
  },
});
