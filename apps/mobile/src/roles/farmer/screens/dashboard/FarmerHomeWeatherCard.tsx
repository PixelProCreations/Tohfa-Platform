import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as RN from 'react-native';
import { ScrollView, StyleSheet, Text, TouchableOpacity, UIManager, View } from 'react-native';
import LottieView from 'lottie-react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { Icon } from '@tohfa/mobile-ui';
import { t, type TranslationKey } from '../../../../i18n/farmer';
import type { FarmWeather, FarmWeatherHourly, WeatherCondition } from '../../api/weather';
import { authPalette as P, spacing, typography } from '../../theme';

import clearDayAnim from '../../assets/weather/clear-day.json';
import clearNightAnim from '../../assets/weather/clear-night.json';
import partlyCloudyDayAnim from '../../assets/weather/partly-cloudy-day.json';
import partlyCloudyNightAnim from '../../assets/weather/partly-cloudy-night.json';
import overcastAnim from '../../assets/weather/overcast.json';
import rainAnim from '../../assets/weather/rain.json';
import thunderstormsRainAnim from '../../assets/weather/thunderstorms-rain.json';
import fogAnim from '../../assets/weather/fog.json';

const RN_ANIMATED = 'Animated' in RN ? RN.Animated : undefined;
const HAS_ANIMATED = typeof RN_ANIMATED?.Value === 'function' && typeof RN_ANIMATED?.loop === 'function';

const isLottieLinked =
  typeof UIManager?.hasViewManagerConfig === 'function' &&
  (UIManager.hasViewManagerConfig('LottieAnimationView') || UIManager.hasViewManagerConfig('RNTLottieAnimationView'));

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

export type FarmerSkyPhase = 'morning' | 'afternoon' | 'evening' | 'night';

export interface FarmerSkyScene {
  phase: FarmerSkyPhase;
  isNight: boolean;
  isDarkSurface: boolean;
  topColor: string;
  bottomColor: string;
  orbColor: string;
  arcTrackColor: string;
  arcProgressColor: string;
  arcProgress: number;
  startLabelKey: TranslationKey;
  endLabelKey: TranslationKey;
  phaseLabelKey: TranslationKey;
}

/** Minutes since midnight in Asia/Kolkata (UTC+05:30). */
export function istMinutesOfDay(isoOrDate?: string | Date | null): number {
  let ms = Date.now();
  if (isoOrDate instanceof Date) {
    if (!Number.isNaN(isoOrDate.getTime())) ms = isoOrDate.getTime();
  } else if (typeof isoOrDate === 'string' && isoOrDate.trim() !== '') {
    const parsed = Date.parse(isoOrDate);
    if (!Number.isNaN(parsed)) ms = parsed;
  }
  const ist = new Date(ms + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

export function formatHourLabelIst(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return '';
  const ist = new Date(parsed + IST_OFFSET_MS);
  const hour24 = ist.getUTCHours();
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${hour12} ${suffix}`;
}

/**
 * Resolves a Farmer-Green-themed sky gradient, celestial phase, and horizon
 * arc progress (`0..1`) from live condition + IST clock:
 *  - Daytime uses crisp botanical sage/mint shades matching Farmer Green cards
 *  - Dusk blends warm harvest cream & sage
 *  - Night transitions to deep botanical forest night (`otpInk` -> `splashDark`)
 */
export function resolveFarmerSkyScene(
  condition: WeatherCondition | undefined,
  isoOrDate?: string | Date | null,
): FarmerSkyScene {
  const mins = istMinutesOfDay(isoOrDate);
  const hour = mins / 60;
  const clockNight = hour < 6 || hour >= 19;
  const isNight = condition === 'CLEAR_NIGHT' || clockNight;

  let phase: FarmerSkyPhase = 'afternoon';
  if (isNight) {
    phase = 'night';
  } else if (hour < 11) {
    phase = 'morning';
  } else if (hour < 17) {
    phase = 'afternoon';
  } else {
    phase = 'evening';
  }

  let isDarkSurface = isNight;
  let topColor: string = P.mintTintBg;
  let bottomColor: string = P.greenPaleBg;

  if (phase === 'morning') {
    topColor = P.lightGreen50;
    bottomColor = P.mintTintBg;
  } else if (phase === 'evening') {
    topColor = P.paleCreamBg;
    bottomColor = P.lightGreen;
  } else if (phase === 'night') {
    topColor = P.otpInk;
    bottomColor = P.splashDark;
  }

  // Every night variant (clear, cloudy, fog, rain, storm) keeps the owner-approved clear-night pair
  // (P.otpInk -> P.splashDark, set in the night branch above). The weather arrives after first paint, so any other
  // night gradient would make the card flash from the clear-night look to a different one once the condition loads.
  // The branches below therefore only override DAYTIME colours; at night they just keep the dark surface flag.
  if (condition === 'THUNDERSTORM') {
    isDarkSurface = true;
    if (!isNight) {
      topColor = P.deepGreen;
      bottomColor = P.splashDark;
    }
  } else if (condition === 'RAIN' || condition === 'LIGHT_RAIN') {
    if (isNight) {
      isDarkSurface = true;
    } else {
      topColor = P.sageTintBg;
      bottomColor = P.green100;
    }
  } else if (condition === 'CLOUDY' || condition === 'FOG') {
    if (isNight) {
      isDarkSurface = true;
    } else {
      topColor = P.sageTintBg;
      bottomColor = P.green100;
    }
  }

  // Daytime arc spans 06:00 -> 19:00 (13h); nighttime moon arc spans 19:00 -> 06:00 (11h).
  let arcProgress = 0.5;
  if (isNight) {
    const nightHour = hour >= 19 ? hour - 19 : hour + 5;
    arcProgress = Math.max(0.04, Math.min(0.96, nightHour / 11));
  } else {
    arcProgress = Math.max(0.04, Math.min(0.96, (hour - 6) / 13));
  }

  return {
    phase,
    isNight,
    isDarkSurface,
    topColor,
    bottomColor,
    orbColor: isDarkSurface ? P.weatherSunGlow : P.orange600,
    arcTrackColor: isDarkSurface ? P.green200 : P.brandGreen,
    arcProgressColor: isDarkSurface ? P.weatherSunGlow : P.orange600,
    arcProgress,
    startLabelKey: isNight ? 'farmer.dashboard.weather.moonriseLabel' : 'farmer.dashboard.weather.sunriseLabel',
    endLabelKey: isNight ? 'farmer.dashboard.weather.moonsetLabel' : 'farmer.dashboard.weather.sunsetLabel',
    phaseLabelKey: `farmer.dashboard.weather.phase.${phase}` as TranslationKey,
  };
}

export function celestialArcPoint(progress: number): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(1, progress));
  const x0 = 10;
  const y0 = 32;
  const x1 = 70;
  const y1 = 2;
  const x2 = 130;
  const y2 = 32;
  const omt = 1 - clamped;
  const x = omt * omt * x0 + 2 * omt * clamped * x1 + clamped * clamped * x2;
  const y = omt * omt * y0 + 2 * omt * clamped * y1 + clamped * clamped * y2;
  return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
}

function lottieForCondition(condition: WeatherCondition | undefined, isNight: boolean) {
  switch (condition) {
    case 'THUNDERSTORM':
      return thunderstormsRainAnim;
    case 'LIGHT_RAIN':
    case 'RAIN':
      return rainAnim;
    case 'FOG':
      return fogAnim;
    case 'CLOUDY':
      return overcastAnim;
    case 'PARTLY_CLOUDY':
      return isNight ? partlyCloudyNightAnim : partlyCloudyDayAnim;
    case 'CLEAR_NIGHT':
      return clearNightAnim;
    case 'CLEAR':
    default:
      return isNight ? clearNightAnim : clearDayAnim;
  }
}

function CelestialGlyph({
  condition,
  isNight,
  size = 56,
  darkBg = true,
}: {
  condition: WeatherCondition | undefined;
  isNight: boolean;
  size?: number;
  darkBg?: boolean;
}) {
  const cloudOutline = darkBg ? 'none' : P.blueGrey400;
  const sunFill = darkBg ? P.weatherSunGold : P.orange500;
  const rainStroke = darkBg ? P.skyTint : P.blue700;
  if (condition === 'THUNDERSTORM') {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
        <Path
          d="M14 29h20a7 7 0 0 0 .8-13.95 10 10 0 0 0-19.3-2.5A7 7 0 0 0 14 29z"
          fill={P.weatherCloudShadow}
        />
        <Path d="M25 27l-4 8h5l-3 9 9-12h-5l3-5h-5z" fill={P.weatherSunGold} />
      </Svg>
    );
  }
  if (condition === 'RAIN' || condition === 'LIGHT_RAIN') {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
        <Path
          d="M14 28h20a7 7 0 0 0 .8-13.95 10 10 0 0 0-19.3-2.5A7 7 0 0 0 14 28z"
          fill={P.weatherCloudWhite}
          stroke={cloudOutline}
          strokeWidth={darkBg ? '0' : '1.2'}
        />
        <Line x1="18" y1="32" x2="15" y2="39" stroke={rainStroke} strokeWidth="2.4" strokeLinecap="round" />
        <Line x1="25" y1="32" x2="22" y2="39" stroke={rainStroke} strokeWidth="2.4" strokeLinecap="round" />
        {condition === 'RAIN' ? (
          <Line x1="32" y1="32" x2="29" y2="39" stroke={rainStroke} strokeWidth="2.4" strokeLinecap="round" />
        ) : null}
      </Svg>
    );
  }
  if (condition === 'FOG') {
    const fogColor = darkBg ? P.weatherCloudWhite : P.sageMutedText;
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
        <Line x1="10" y1="18" x2="38" y2="18" stroke={fogColor} strokeWidth="2.8" strokeLinecap="round" opacity={0.9} />
        <Line x1="14" y1="25" x2="40" y2="25" stroke={fogColor} strokeWidth="2.8" strokeLinecap="round" opacity={0.75} />
        <Line x1="8" y1="32" x2="34" y2="32" stroke={fogColor} strokeWidth="2.8" strokeLinecap="round" opacity={0.65} />
      </Svg>
    );
  }
  if (condition === 'CLOUDY') {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
        <Path
          d="M14 33h21a7.5 7.5 0 0 0 .8-14.95 10.5 10.5 0 0 0-20.3-2.5A7.5 7.5 0 0 0 14 33z"
          fill={P.weatherCloudWhite}
          stroke={cloudOutline}
          strokeWidth={darkBg ? '0' : '1.2'}
          opacity={0.95}
        />
      </Svg>
    );
  }
  if (condition === 'PARTLY_CLOUDY') {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
        {isNight ? (
          <Path d="M25 10a9 9 0 1 0 9 11 7 7 0 0 1-9-11z" fill={P.weatherSunGlow} />
        ) : (
          <Circle cx="18" cy="17" r="7.5" fill={sunFill} />
        )}
        <Path
          d="M15 35h19a6.5 6.5 0 0 0 .6-12.95 9 9 0 0 0-17.4-2.1A6.5 6.5 0 0 0 15 35z"
          fill={P.weatherCloudWhite}
          stroke={cloudOutline}
          strokeWidth={darkBg ? '0' : '1.2'}
        />
      </Svg>
    );
  }
  if (isNight) {
    return (
      <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
        <Circle cx="24" cy="24" r="16" fill={P.weatherSunGlow} opacity={0.14} />
        <Path
          d="M32 28.5A11.5 11.5 0 1 1 19.5 11a9 9 0 0 0 12.5 17.5z"
          fill={P.weatherSunGlow}
        />
        <Path d="M35 12l1 2.4 2.4 1-2.4 1-1 2.4-1-2.4-2.4-1 2.4-1 1-2.4z" fill={P.weatherSunGold} />
        <Circle cx="14" cy="13" r="1.4" fill={P.weatherCloudWhite} opacity={0.85} />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" fill="none">
      <Circle cx="24" cy="24" r="16" fill={P.weatherSunGold} opacity={darkBg ? 0.22 : 0.28} />
      <Circle cx="24" cy="24" r="9.5" fill={sunFill} />
      <Line x1="24" y1="5" x2="24" y2="10" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="24" y1="38" x2="24" y2="43" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="5" y1="24" x2="10" y2="24" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="38" y1="24" x2="43" y2="24" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="10.6" y1="10.6" x2="14.2" y2="14.2" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="33.8" y1="33.8" x2="37.4" y2="37.4" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="10.6" y1="37.4" x2="14.2" y2="33.8" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
      <Line x1="33.8" y1="14.2" x2="37.4" y2="10.6" stroke={sunFill} strokeWidth="2.4" strokeLinecap="round" />
    </Svg>
  );
}

function DayNightHorizonArc({ scene }: { scene: FarmerSkyScene }) {
  const pt = celestialArcPoint(scene.arcProgress);
  const arcLabelColor = scene.isDarkSurface ? P.green200 : P.sageMutedText;
  const arcPhaseColor = scene.isDarkSurface ? P.white : P.brandGreen;
  return (
    <View style={styles.arcWrap} testID="farmerWeather.horizonArc">
      <Svg width={140} height={36} viewBox="0 0 140 36" fill="none">
        <Line x1="6" y1="32" x2="134" y2="32" stroke={scene.arcTrackColor} strokeWidth="1" strokeOpacity="0.45" />
        <Path
          d="M 10 32 Q 70 2 130 32"
          stroke={scene.arcTrackColor}
          strokeWidth="1.6"
          strokeDasharray="3 3"
          strokeLinecap="round"
          strokeOpacity="0.7"
        />
        <Circle cx={pt.x} cy={pt.y} r="7.5" fill={scene.orbColor} fillOpacity="0.25" />
        <Circle cx={pt.x} cy={pt.y} r="4.2" fill={scene.orbColor} />
      </Svg>
      <View style={styles.arcLabelsRow}>
        <Text style={[styles.arcTimeText, { color: arcLabelColor }]}>{t(scene.startLabelKey)}</Text>
        <Text style={[styles.arcPhaseText, { color: arcPhaseColor }]}>{t(scene.phaseLabelKey)}</Text>
        <Text style={[styles.arcTimeText, { color: arcLabelColor }]}>{t(scene.endLabelKey)}</Text>
      </View>
    </View>
  );
}

export interface FarmerHomeWeatherCardProps {
  weather: FarmWeather | null;
  onNavigateToWeather?: (() => void) | undefined;
  /** The last weather load failed. With no weather to show, the card says so instead of placeholder readings. */
  unavailable?: boolean | undefined;
  /** Reloads the weather; shown as Retry in the unavailable state. */
  onRetry?: (() => void) | undefined;
}

export function FarmerHomeWeatherCard({
  weather,
  onNavigateToWeather,
  unavailable = false,
  onRetry,
}: FarmerHomeWeatherCardProps) {
  const showUnavailable = unavailable && weather === null;
  const [hourlyOpen, setHourlyOpen] = useState(false);
  const [selectedHourIdx, setSelectedHourIdx] = useState<number | null>(null);

  const pulseAnim = useRef(HAS_ANIMATED ? new RN_ANIMATED!.Value(0) : null).current;
  const driftAnim = useRef(HAS_ANIMATED ? new RN_ANIMATED!.Value(0) : null).current;

  useEffect(() => {
    if (!HAS_ANIMATED || !pulseAnim || !driftAnim) return undefined;
    const pulseLoop = RN_ANIMATED!.loop(
      RN_ANIMATED!.sequence([
        RN_ANIMATED!.timing(pulseAnim, { toValue: 1, duration: 2400, useNativeDriver: true }),
        RN_ANIMATED!.timing(pulseAnim, { toValue: 0, duration: 2400, useNativeDriver: true }),
      ]),
    );
    const driftLoop = RN_ANIMATED!.loop(
      RN_ANIMATED!.sequence([
        RN_ANIMATED!.timing(driftAnim, { toValue: 1, duration: 3600, useNativeDriver: true }),
        RN_ANIMATED!.timing(driftAnim, { toValue: 0, duration: 3600, useNativeDriver: true }),
      ]),
    );
    pulseLoop.start();
    driftLoop.start();
    return () => {
      pulseLoop.stop();
      driftLoop.stop();
    };
  }, [pulseAnim, driftAnim]);

  const hourlySlots: readonly FarmWeatherHourly[] = weather?.hourly ?? [];
  const activeHour: FarmWeatherHourly | null =
    selectedHourIdx !== null && selectedHourIdx >= 0 && selectedHourIdx < hourlySlots.length
      ? hourlySlots[selectedHourIdx] ?? null
      : null;

  const displayCondition: WeatherCondition | undefined = activeHour?.condition ?? weather?.current.condition;
  const displayTempC = activeHour?.temperatureC ?? weather?.current.temperatureC;
  const displayAt = activeHour?.at ?? weather?.observedAt ?? null;

  const scene = useMemo(
    () => resolveFarmerSkyScene(displayCondition, displayAt),
    [displayCondition, displayAt],
  );

  const weatherTemperature =
    displayTempC !== undefined ? t('farmer.dashboard.weather.temperature', { value: Math.round(displayTempC) }) : '—';
  const weatherCondition = displayCondition
    ? t(`farmer.weather.condition.${displayCondition}` as TranslationKey)
    : '—';
  const weatherHumidity = weather
    ? t('farmer.dashboard.weather.humidityValue', { value: Math.round(weather.current.humidityPct) })
    : '—';
  const weatherWind = weather
    ? t('farmer.dashboard.weather.windValue', { value: Math.round(weather.current.windKph) })
    : '—';
  const weatherRain = weather
    ? t('farmer.dashboard.weather.rainValue', { value: Math.round(weather.current.precipitationChancePct) })
    : '—';
  const isWeatherEstimated = weather != null && weather.provider !== 'openweathermap';

  const todayDaily = weather?.daily?.[0];
  const highLowText =
    todayDaily !== undefined
      ? t('farmer.dashboard.weather.highLow', {
          max: Math.round(todayDaily.maxTempC),
          min: Math.round(todayDaily.minTempC),
        })
      : null;

  const glowStyle =
    HAS_ANIMATED && pulseAnim
      ? {
          opacity: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.95] }),
          transform: [{ scale: pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.07] }) }],
        }
      : undefined;

  const driftStyle =
    HAS_ANIMATED && driftAnim
      ? {
          transform: [{ translateX: driftAnim.interpolate({ inputRange: [0, 1], outputRange: [-4, 4] }) }],
        }
      : undefined;

  const AnimatedView = RN_ANIMATED?.View;
  const lottieSource = lottieForCondition(displayCondition, scene.isNight);
  // Without a snapshot the place is unknown: show the plain "Weather" title, never a default place.
  const locationLabel = weather ? weather.location.village ?? weather.location.farmName : t('farmer.weather.title');

  const starsLayer = (
    <Svg width="100%" height="100%" viewBox="0 0 320 140" fill="none">
      <Circle cx="44" cy="24" r="1.4" fill={P.white} opacity={0.85} />
      <Circle cx="102" cy="18" r="1" fill={P.weatherSunGlow} opacity={0.75} />
      <Circle cx="168" cy="30" r="1.6" fill={P.white} opacity={0.9} />
      <Circle cx="215" cy="14" r="1.1" fill={P.weatherSunGlow} opacity={0.7} />
      <Circle cx="288" cy="36" r="1.3" fill={P.white} opacity={0.8} />
      <Circle cx="76" cy="54" r="1" fill={P.white} opacity={0.55} />
      <Circle cx="242" cy="64" r="1.2" fill={P.weatherSunGlow} opacity={0.6} />
    </Svg>
  );

  const inkPrimary = scene.isDarkSurface ? P.white : P.ink;
  const inkMuted = scene.isDarkSurface ? P.green200 : P.sageMutedText;
  const pillBg = scene.isDarkSurface ? 'rgba(255, 255, 255, 0.16)' : P.white;
  const pillActiveBg = scene.isDarkSurface ? P.white : P.brandGreen;
  const pillText = scene.isDarkSurface ? P.white : P.brandGreen;
  const pillActiveText = scene.isDarkSurface ? P.otpInk : P.white;
  const estimatedTextColor = scene.isDarkSurface ? P.weatherSunGlow : P.orange700;
  const dividerColor = scene.isDarkSurface ? 'rgba(255, 255, 255, 0.16)' : P.green100;
  const statHumidityColor = scene.isDarkSurface ? P.skyTint : P.lightBlue700;
  const statWindColor = scene.isDarkSurface ? P.green200 : P.brandGreen;
  const statRainColor = scene.isDarkSurface ? P.skyTint : P.blue700;

  const dayGlowLayer = (
    <Svg width="100%" height="100%" viewBox="0 0 320 140" fill="none">
      <Circle cx="268" cy="34" r="56" fill={P.weatherSunGold} fillOpacity="0.14" />
      <Circle cx="268" cy="34" r="34" fill={P.orange300} fillOpacity="0.16" />
    </Svg>
  );

  const emblemContent = isLottieLinked ? (
    <LottieView source={lottieSource} autoPlay loop style={styles.lottieView} />
  ) : (
    <CelestialGlyph condition={displayCondition} isNight={scene.isNight} darkBg={scene.isDarkSurface} size={62} />
  );

  return (
    <View style={styles.card} testID="farmerWeather.card">
      {/* Dynamic Google-Weather-style Sky Gradient Background */}
      <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="farmerWeatherSky" x1="0" y1="0" x2="0.3" y2="1">
            <Stop offset="0" stopColor={scene.topColor} stopOpacity="1" />
            <Stop offset="1" stopColor={scene.bottomColor} stopOpacity="1" />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill="url(#farmerWeatherSky)" />
      </Svg>

      {/* Ambient Stars (Night) or Drifting Horizon Glow (Day) */}
      {scene.isNight ? (
        HAS_ANIMATED && AnimatedView ? (
          <AnimatedView style={[styles.ambientStarsWrap, glowStyle]} pointerEvents="none">
            {starsLayer}
          </AnimatedView>
        ) : (
          <View style={styles.ambientStarsWrap} pointerEvents="none">
            {starsLayer}
          </View>
        )
      ) : HAS_ANIMATED && AnimatedView ? (
        <AnimatedView style={[styles.ambientDayGlowWrap, driftStyle]} pointerEvents="none">
          {dayGlowLayer}
        </AnimatedView>
      ) : (
        <View style={styles.ambientDayGlowWrap} pointerEvents="none">
          {dayGlowLayer}
        </View>
      )}

      {/* Top Row: Location + Interactive Pills */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          style={styles.locationRow}
          onPress={onNavigateToWeather}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Icon name="place" size={14} color={inkPrimary} />
          <Text style={[styles.locationText, { color: inkPrimary }]} numberOfLines={1}>
            {locationLabel}
          </Text>
          {activeHour ? (
            <View style={[styles.timePreviewBadge, { backgroundColor: pillBg }]}>
              <Text style={[styles.timePreviewText, { color: pillText }]}>{formatHourLabelIst(activeHour.at)}</Text>
            </View>
          ) : null}
        </TouchableOpacity>

        <View style={styles.headerActionsRow}>
          {hourlySlots.length > 0 ? (
            <TouchableOpacity
              style={[styles.glassPillBtn, { backgroundColor: hourlyOpen ? pillActiveBg : pillBg }]}
              onPress={() => setHourlyOpen((v) => !v)}
              activeOpacity={0.8}
              testID="farmerWeather.toggleHourly"
            >
              <Text style={[styles.glassPillText, { color: hourlyOpen ? pillActiveText : pillText }]}>
                {t('farmer.dashboard.weather.hourly')} {hourlyOpen ? '▴' : '▾'}
              </Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={[styles.glassPillBtn, { backgroundColor: pillBg }]}
            onPress={onNavigateToWeather}
            activeOpacity={0.8}
            testID="farmerWeather.openForecast"
          >
            <Text style={[styles.glassPillText, { color: pillText }]}>
              {t('farmer.dashboard.weather.forecast')} {'>'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {showUnavailable ? (
        // Honest failure state: no temperature, condition or stat placeholders that read like data.
        <View style={styles.unavailableRow} testID="farmerWeather.unavailable">
          <Text style={[styles.condition, styles.unavailableText, { color: inkPrimary }]}>
            {t('farmer.dashboard.weather.unavailable')}
          </Text>
          {onRetry ? (
            <TouchableOpacity
              style={[styles.glassPillBtn, { backgroundColor: pillActiveBg }]}
              onPress={onRetry}
              activeOpacity={0.8}
              accessibilityRole="button"
              testID="farmerWeather.retry"
            >
              <Text style={[styles.glassPillText, { color: pillActiveText }]}>{t('farmer.common.retry')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
      <>
      {/* Main Hero Row: Temperature & Condition + Celestial Animation & Arc */}
      <View style={styles.mainRow}>
        <TouchableOpacity style={styles.leftHeroCol} onPress={onNavigateToWeather} activeOpacity={0.85}>
          <View style={styles.tempRow}>
            <Text style={[styles.temperature, { color: inkPrimary }]} testID="farmerWeather.temperature">
              {weatherTemperature}
            </Text>
            <View style={styles.conditionMetaCol}>
              <Text style={[styles.condition, { color: inkPrimary }]} numberOfLines={1} testID="farmerWeather.condition">
                {weatherCondition}
              </Text>
              {highLowText ? <Text style={[styles.highLowText, { color: inkMuted }]}>{highLowText}</Text> : null}
            </View>
          </View>

          {isWeatherEstimated ? (
            <View style={[styles.estimatedPill, { backgroundColor: pillBg }]}>
              <Text style={[styles.estimatedText, { color: estimatedTextColor }]}>
                {t('farmer.dashboard.weather.estimatedLabel')}
              </Text>
            </View>
          ) : null}

          <DayNightHorizonArc scene={scene} />
        </TouchableOpacity>

        {HAS_ANIMATED && AnimatedView ? (
          <AnimatedView style={[styles.emblemCol, driftStyle]}>{emblemContent}</AnimatedView>
        ) : (
          <View style={styles.emblemCol}>{emblemContent}</View>
        )}
      </View>

      {/* Expandable Interactive Hourly Scrubber (Day <-> Night live transition) */}
      {hourlyOpen && hourlySlots.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.hourlyScroll}
          testID="farmerWeather.hourlyStrip"
        >
          <TouchableOpacity
            style={[styles.hourlyChip, { backgroundColor: selectedHourIdx === null ? pillActiveBg : pillBg }]}
            onPress={() => setSelectedHourIdx(null)}
            activeOpacity={0.8}
            testID="farmerWeather.hour.now"
          >
            <Text style={[styles.hourlyTimeText, { color: selectedHourIdx === null ? pillActiveText : inkMuted }]}>
              {t('farmer.dashboard.weather.now')}
            </Text>
            <CelestialGlyph
              condition={weather?.current.condition}
              isNight={resolveFarmerSkyScene(weather?.current.condition, weather?.observedAt).isNight}
              darkBg={selectedHourIdx === null ? !scene.isDarkSurface : scene.isDarkSurface}
              size={22}
            />
            <Text style={[styles.hourlyTempText, { color: selectedHourIdx === null ? pillActiveText : inkPrimary }]}>
              {weather ? t('farmer.dashboard.weather.temperature', { value: Math.round(weather.current.temperatureC) }) : '—'}
            </Text>
          </TouchableOpacity>

          {hourlySlots.map((slot, idx) => {
            const active = selectedHourIdx === idx;
            const slotNight = resolveFarmerSkyScene(slot.condition, slot.at).isNight;
            return (
              <TouchableOpacity
                key={`${slot.at}-${idx}`}
                style={[styles.hourlyChip, { backgroundColor: active ? pillActiveBg : pillBg }]}
                onPress={() => setSelectedHourIdx(active ? null : idx)}
                activeOpacity={0.8}
                testID={`farmerWeather.hour.${idx}`}
              >
                <Text style={[styles.hourlyTimeText, { color: active ? pillActiveText : inkMuted }]}>
                  {formatHourLabelIst(slot.at)}
                </Text>
                <CelestialGlyph
                  condition={slot.condition}
                  isNight={slotNight}
                  darkBg={active ? !scene.isDarkSurface : scene.isDarkSurface}
                  size={22}
                />
                <Text style={[styles.hourlyTempText, { color: active ? pillActiveText : inkPrimary }]}>
                  {t('farmer.dashboard.weather.temperature', { value: Math.round(slot.temperatureC) })}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Bottom Glass Telemetry Strip */}
      <View style={[styles.bottomRow, { borderTopColor: dividerColor }]}>
        <View style={[styles.statPill, { backgroundColor: pillBg }]}>
          <View style={styles.statMetric}>
            <Icon name="water_drop" size={14} color={statHumidityColor} />
            <Text style={[styles.statValue, { color: inkPrimary }]}>{weatherHumidity}</Text>
          </View>
          <Text style={[styles.statLabel, { color: inkMuted }]}>{t('farmer.dashboard.weather.humidity')}</Text>
        </View>
        <View style={[styles.statPill, { backgroundColor: pillBg }]}>
          <View style={styles.statMetric}>
            <Icon name="air" size={14} color={statWindColor} />
            <Text style={[styles.statValue, { color: inkPrimary }]}>{weatherWind}</Text>
          </View>
          <Text style={[styles.statLabel, { color: inkMuted }]}>{t('farmer.dashboard.weather.wind')}</Text>
        </View>
        <View style={[styles.statPill, { backgroundColor: pillBg }]}>
          <View style={styles.statMetric}>
            <Icon name="rainy" size={14} color={statRainColor} />
            <Text style={[styles.statValue, { color: inkPrimary }]}>{weatherRain}</Text>
          </View>
          <Text style={[styles.statLabel, { color: inkMuted }]}>{t('farmer.dashboard.weather.rain')}</Text>
        </View>
      </View>
      </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 22,
    padding: 16,
    overflow: 'hidden',
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 5,
  },
  ambientStarsWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  ambientDayGlowWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 150,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  locationRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  locationText: {
    color: P.white,
    fontSize: typography.bodySmall,
    fontWeight: '700',
    flexShrink: 1,
  },
  timePreviewBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  timePreviewText: {
    color: P.white,
    fontSize: typography.caption,
    fontWeight: '700',
  },
  headerActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  glassPillBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderRadius: 12,
  },
  glassPillBtnActive: {
    backgroundColor: P.white,
  },
  glassPillText: {
    color: P.white,
    fontSize: typography.caption,
    fontWeight: '700',
  },
  glassPillTextActive: {
    color: P.slate900,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  leftHeroCol: {
    flex: 1,
    paddingRight: 8,
  },
  tempRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  temperature: {
    fontSize: 36,
    fontWeight: '800',
    color: P.white,
    letterSpacing: -1,
  },
  conditionMetaCol: {
    flex: 1,
  },
  condition: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.white,
  },
  highLowText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.85)',
    marginTop: 2,
  },
  estimatedPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginTop: 4,
  },
  estimatedText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.weatherSunGlow,
  },
  unavailableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  unavailableText: {
    flex: 1,
  },
  arcWrap: {
    marginTop: 8,
    width: 140,
  },
  arcLabelsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: -4,
  },
  arcTimeText: {
    fontSize: typography.caption,
    color: 'rgba(255, 255, 255, 0.72)',
    fontWeight: '600',
  },
  arcPhaseText: {
    fontSize: typography.caption,
    color: P.white,
    fontWeight: '700',
  },
  emblemCol: {
    width: 84,
    height: 84,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lottieView: {
    width: 84,
    height: 84,
  },
  hourlyScroll: {
    gap: 8,
    paddingVertical: 8,
    marginBottom: 8,
  },
  hourlyChip: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    minWidth: 60,
    gap: 4,
  },
  hourlyChipActive: {
    backgroundColor: P.white,
  },
  hourlyTimeText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.9)',
  },
  hourlyTimeTextActive: {
    color: P.slate900,
  },
  hourlyTempText: {
    fontSize: typography.bodySmall,
    fontWeight: '800',
    color: P.white,
  },
  hourlyTempTextActive: {
    color: P.slate900,
  },
  bottomRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.16)',
  },
  statPill: {
    flex: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  statMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statValue: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    color: P.white,
  },
  statLabel: {
    fontSize: typography.caption,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 1,
  },
});
