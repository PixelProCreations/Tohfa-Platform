import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import {
  evalMarketBlock,
  getMyFarmerProfile,
  getSystemConfig,
  listAllMyCertifications,
  type Certification,
  type FarmerProfile,
} from '../../api/farmer';
import { getFarmWeather, type FarmWeather } from '../../api/weather';
import { getFairPriceCeilings, getMyListings, type Listing } from '../../api/listings';
import { listNotifications } from '../../api/notifications';
import { listDailyTips } from '../../api/dailyTips';
import { getMyWallet, type Wallet } from '../../api/wallet';
import { useMyEarnings } from '../../api/earnings';
import type { Money } from '@tohfa/shared-types';
import { listAllActiveFarmCrops, type ActiveFarmCropsResult, type PlotFarmCrop } from '../../api/crops';
import { listArticles, listGroups, listTrainings, listVideos } from '../../api/learning';
import { EmptyState, ErrorState, Icon, ModalSafeArea, ScreenStatusBar, Skeleton, SafeAreaView } from '@tohfa/mobile-ui';
import { getLocale, t, type TranslationKey } from '../../../../i18n/farmer';

import { authPalette as P, colors, lineHeights, MIN_TOUCH_TARGET, radius, spacing, typography, weights } from '../../theme';
import { FarmerInitialsAvatar } from '../profile/profileSections/FarmerInitialsAvatar';
import { getGreetingKey } from '../../utils/greeting';
import type { CropItem } from '../farm/crops/ProduceCalendarScreen';
import { toActiveCropData } from './ActiveCropsScreen';
import { CropThumb } from '../farm/crops/CropThumb';
import { FlagMilestoneIcon } from '../farm/crops/cropDetail/icons';
import { FarmerHomeWeatherCard } from './FarmerHomeWeatherCard';
import { CropMilestonesPickerModal, type CropMilestonesPickerRow } from './CropMilestonesPickerModal';
import { CropManagementSheet } from '../farm/crops/CropManagementSheet';
import { pricePerKgLabel } from '../listings/listingFormat';
import {
  counterOfferAlert,
  cropCardView,
  DASHBOARD_CROP_PREVIEW_LIMIT,
  earningsView,
  headerAmount,
  marketStatusCard,
  selectCropPreview,
  selectNextHarvest,
  selectTileCeiling,
  summarizeCertifications,
  walletBalance,
  type CertSummary,
  type CropCardView,
  type EarningsView,
  type NextHarvest,
  type WidgetState,
} from './dashboardWidgets';
import { marketCardText } from './marketStatusText';
import { formatDayMonth, plantingStatusLabel } from './tohfaCalendarText';
import { useMarketStatus } from './useMarketStatus';
import { clampTipIndex, tipPagesFor, type TipsState } from './dailyTipsLogic';

/** SPEC GAP: the dashboard search filters on-device (no API schema); a generic ceiling on the query length. */
const SEARCH_MAX_LENGTH = 100;

/** Header card label line height: the caption size at the token body ratio (11 -> 16). */
const MINI_LABEL_LINE = Math.round(typography.caption * lineHeights.body);

/** Header "Next harvest" tile value: crop name plus a short IST day countdown. */
function nextHarvestValue(next: NextHarvest | null): string {
  if (next === null) return '—';
  const crop = next.entry.crop.cropName;
  const days = next.daysToHarvest;
  if (days < 0) return t('farmer.dashboard.header.nextHarvestOverdue', { crop, days: Math.abs(days) });
  if (days === 0) return t('farmer.dashboard.header.nextHarvestToday', { crop });
  if (days === 1) return t('farmer.dashboard.header.nextHarvestTomorrow', { crop });
  return t('farmer.dashboard.header.nextHarvestInDays', { crop, days });
}

/** Header "Next harvest" chip: the countdown alone, shown under the crop name. */
function nextHarvestChip(next: NextHarvest): string {
  const days = next.daysToHarvest;
  if (days < 0) return t('farmer.dashboard.header.harvestChipOverdue', { days: Math.abs(days) });
  if (days === 0) return t('farmer.dashboard.header.harvestChipToday');
  if (days === 1) return t('farmer.dashboard.header.harvestChipTomorrow');
  return t('farmer.dashboard.header.harvestChipInDays', { days });
}

/** "↑ +12.5%" chip text for the Earned card (the arrow is an icon beside it). */
function earnedChangeText(change: NonNullable<EarningsView['change']>): string {
  const percent = change.percent;
  if (change.direction === 'up') return t('farmer.dashboard.header.earnedChangeUp', { percent });
  if (change.direction === 'down') return t('farmer.dashboard.header.earnedChangeDown', { percent });
  return t('farmer.dashboard.header.earnedChangeFlat', { percent });
}

/**
 * One header card (design 2026-12-23: Upcoming Harvest / Earned This Month / Wallet Balance). Each
 * card is icon + one-line label, a one-line value, then an optional chip and caption.
 */
interface HeaderTile {
  key: 'harvest' | 'earned' | 'wallet';
  icon: React.ReactNode;
  label: string;
  /** Big one-line value, or the neutral dash. */
  value: string;
  /** What a screen reader says after the label (may be fuller than `value`). */
  a11yValue: string;
  chip: { text: string; icon: string; tone: 'positive' | 'negative' | 'neutral' } | null;
  caption: string | null;
  onPress: (() => void) | undefined;
}

/** Sprout mark for the Upcoming Harvest card (the icon font subset has no sprout glyph). */
function HeaderSproutIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 21V11" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <Path d="M12 13C12 9 9.5 6.5 5 6.5C5 10.5 7.5 13 12 13Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      <Path d="M12 11C12 7 14.5 4 19 4C19 8 16.5 11 12 11Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </Svg>
  );
}

/** Coin-stack mark for the Earned This Month card (no such glyph in the icon font subset). */
function HeaderCoinsIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 6C5 4.9 8.1 4 12 4C15.9 4 19 4.9 19 6C19 7.1 15.9 8 12 8C8.1 8 5 7.1 5 6Z" stroke={color} strokeWidth="2" />
      <Path d="M5 6V10C5 11.1 8.1 12 12 12C15.9 12 19 11.1 19 10V6" stroke={color} strokeWidth="2" />
      <Path d="M5 10V14C5 15.1 8.1 16 12 16C15.9 16 19 15.1 19 14V10" stroke={color} strokeWidth="2" />
      <Path d="M5 14V18C5 19.1 8.1 20 12 20C15.9 20 19 19.1 19 18V14" stroke={color} strokeWidth="2" />
    </Svg>
  );
}

/** Outlined wallet mark for the Wallet Balance card (matches the outlined sprout & coin icons). */
function HeaderWalletIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="6" width="18" height="13" rx="2.5" stroke={color} strokeWidth="2" />
      <Path d="M15 11H21V14H15C14.17 14 13.5 13.33 13.5 12.5C13.5 11.67 14.17 11 15 11Z" stroke={color} strokeWidth="2" strokeLinejoin="round" />
      <Circle cx="15.5" cy="12.5" r="0.9" fill={color} />
    </Svg>
  );
}

function certGridSubtitle(summary: CertSummary): string {
  switch (summary.kind) {
    case 'none':
      return t('farmer.dashboard.menu.profileSubtitleNone');
    case 'valid':
    case 'expiring':
      if (summary.days === 0) return t('farmer.dashboard.menu.certificationsRenewalToday');
      if (summary.days === 1) return t('farmer.dashboard.menu.certificationsRenewalTomorrow');
      return t('farmer.dashboard.menu.profileSubtitle', { days: summary.days });
    case 'pending':
      return t('farmer.certifications.status.UNVERIFIED');
    case 'expired':
      return t('farmer.dashboard.menu.certificationsExpired');
    case 'rejected':
      return t('farmer.certifications.status.REJECTED');
  }
}

function cropCountSubtitle(total: number, totalIsExact: boolean): string {
  if (total === 0) return t('farmer.dashboard.menu.cropCountNone');
  if (!totalIsExact) return t('farmer.dashboard.menu.cropCountPartial', { count: total });
  if (total === 1) return t('farmer.dashboard.menu.cropCountOne');
  return t('farmer.dashboard.menu.cropCount', { count: total });
}

function milestonesSubtitle(total: number): string {
  if (total === 0) return t('farmer.dashboard.menu.milestonesSubtitleNone');
  if (total === 1) return t('farmer.dashboard.menu.milestonesSubtitleOne');
  return t('farmer.dashboard.menu.milestonesSubtitle', { count: total });
}

/** Same wording ActiveCropsScreen uses for a crop's harvest status. */
function cropHarvestText(view: CropCardView): string {
  if (view.daysToHarvest === null) {
    return t(
      view.status === 'PLANNED'
        ? 'farmer.crops.activeCrops.statusPlanned'
        : 'farmer.crops.activeCrops.statusGrowingNoDate',
    );
  }
  if (view.daysToHarvest < 0) {
    return t('farmer.crops.activeCrops.statusOverdue', { days: Math.abs(view.daysToHarvest) });
  }
  return t('farmer.crops.activeCrops.statusHarvestIn', { days: view.daysToHarvest });
}

/**
 * The Crop Milestones picker's plot line. Owner 2026-12-14: a PLANNED crop has not started growing, so
 * days since planted_on ("6 days") meant nothing there; it shows its planting date instead ("Upper
 * terrace · Planting 20 Dec"), or the plot alone when none is set. A crop in the ground keeps
 * "plot · N days", the same text as the home crop card.
 */
function pickerPlotLine(view: CropCardView, plantedOn: string | null): string {
  if (view.status === 'PLANNED') {
    return plantedOn === null
      ? view.plotName
      : t('farmer.dashboard.crops.plotLinePlanting', { plot: view.plotName, date: formatDayMonth(plantedOn) });
  }
  return view.daysOld === null
    ? view.plotName
    : t('farmer.dashboard.crops.plotLine', { plot: view.plotName, days: view.daysOld });
}

// Splits a trailing "(...)" suffix off a display name, e.g. seed/demo accounts
// labeled "Suresh Gowda (Expiring Soon)" for QA identification -- a real
// farmer's name never has one, so this renders as a single Text with no
// suffix in that case.
function splitNameSuffix(fullName: string): { base: string; suffix: string | null } {
  const match = fullName.match(/^(.*\S)\s+(\([^)]*\))\s*$/);
  return match ? { base: match[1]!, suffix: match[2]! } : { base: fullName, suffix: null };
}

function HeaderSearchIcon({ size = 19, color = colors.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="11" cy="11" r="7" stroke={color} strokeWidth="2.2" />
      <Path d="M20 20L16.2 16.2" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
    </Svg>
  );
}

function HeaderBellIcon({ size = 19, color = colors.white }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M13.73 21a2 2 0 0 1-3.46 0"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

interface DashboardScreenProps {
  onNavigateToListings?: () => void;
  onNavigateToCreateListing?: () => void;
  onNavigateToWallet?: () => void;
  onNavigateToProfile?: () => void;
  onNavigateToCertifications?: () => void;
  onNavigateToNotifications?: () => void;
  onNavigateToFarmManagement?: () => void;
  /** Rows of the Crop Management popup (owner 2026-12-15: it replaced the Crop Management screen). */
  onNavigateToInputManagement?: () => void;
  onNavigateToSoilManagement?: () => void;
  onNavigateToPestManagement?: () => void;
  onNavigateToWeather?: () => void;
  onNavigateToActiveCrops?: () => void;
  /** BR-07: the "Fair Prices" quick button; App opens the TOHFA Calendar on its Fair prices section. */
  onNavigateToFairPrices?: () => void;
  onNavigateToAttendance?: () => void;
  onNavigateToTohfaCalendar?: () => void;
  onNavigateToLearningHub?: () => void;
  onNavigateToProduceCalendar?: () => void;
  /** Same payload ActiveCropsScreen hands CropDetailScreen, which re-fetches the crop by its real id. */
  onNavigateToCropDetail?: (crop: CropItem) => void;
  /** Crop Milestones tile (owner 2026-12-14): opens this crop's milestones, same payload as onNavigateToCropDetail. */
  onNavigateToCropMilestones?: (crop: CropItem) => void;
  /** Opens the New Crop form; drives the Active Crops empty state's 'Add crop' action. */
  onNavigateToNewCrop?: () => void;
  onNavigateToCounterOffer?: (listing?: Listing) => void;
  onNavigateToInventory?: () => void;
  /** Accepted for App.tsx's existing wiring; Home no longer has an audit tile (the Profile audits card does). */
  onNavigateToAudits?: () => void;
}

export function DashboardScreen({
  onNavigateToListings,
  onNavigateToCreateListing,
  onNavigateToWallet,
  onNavigateToProfile,
  onNavigateToCertifications,
  onNavigateToNotifications,
  onNavigateToCounterOffer,
  onNavigateToFarmManagement,
  onNavigateToInputManagement,
  onNavigateToSoilManagement,
  onNavigateToPestManagement,
  onNavigateToWeather,
  onNavigateToActiveCrops,
  onNavigateToFairPrices,
  onNavigateToAttendance,
  onNavigateToTohfaCalendar,
  onNavigateToLearningHub,
  onNavigateToProduceCalendar,
  onNavigateToCropDetail,
  onNavigateToCropMilestones,
  onNavigateToNewCrop,
  onNavigateToInventory,
}: DashboardScreenProps): React.JSX.Element {
  const [profile, setProfile] = useState<FarmerProfile | null>(null);
  // Listings the server has already marked COUNTER_OFFERED. The list response
  // carries the listing's `activeCounterOffer` inline, so the dashboard alert
  // needs no second round-trip -- same call ListingsScreen makes.
  const [counterOfferListings, setCounterOfferListings] = useState<Listing[]>([]);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState<number>(0);
  const [warningThreshold, setWarningThreshold] = useState<number>(30);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [showSearch, setShowSearch] = useState<boolean>(false);
  // Tip of the Day pager: container width (each page is exactly that wide) and the page showing.
  const [tipWidth, setTipWidth] = useState<number>(0);
  const [tipIndex, setTipIndex] = useState<number>(0);
  // Tips an admin wrote (GET /farmers/me/daily-tips). Loading and error both show the built-in tips.
  const [tipsState, setTipsState] = useState<TipsState>({ kind: 'loading' });
  // Tips whose picture failed to load: they show text only.
  const [failedTipImages, setFailedTipImages] = useState<ReadonlySet<string>>(new Set());
  const tipPages = tipPagesFor(tipsState, getLocale());
  const activeTipIndex = clampTipIndex(tipIndex, tipPages.length);
  const [searchQuery, setSearchQuery] = useState<string>('');
  // Crop Milestones tile with several active crops (owner 2026-12-14): the 'Choose a crop' sheet.
  const [showMilestonesPicker, setShowMilestonesPicker] = useState<boolean>(false);
  // Owner 2026-12-15: Crop Management is a popup over Home (grid tile, search result, milestones fallback), not a screen.
  const [showCropManagementSheet, setShowCropManagementSheet] = useState<boolean>(false);
  // iOS cannot present a Modal while another one is still sliding away, so the search result waits for
  // the search Modal's onDismiss before opening the popup; Android opens it straight away.
  const openCropManagementAfterSearch = useRef<boolean>(false);

  // Farm weather (loaded by loadWeather below). Declared here because the search's Weather result
  // names the farm's real village from it, and names no place until it is known.
  const [weather, setWeather] = useState<FarmWeather | null>(null);
  const [weatherFailed, setWeatherFailed] = useState(false);
  const weatherPlace = weather ? (weather.location.village ?? weather.location.farmName).trim() : '';

  const searchItems = useMemo(() => [
    {
      id: 'produce-calendar',
      title: t('farmer.dashboard.search.produceCalendar.title'),
      subtitle: t('farmer.dashboard.search.produceCalendar.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'calendar-today',
      iconBg: P.twEmerald100,
      iconColor: P.twGreen800,
      keywords: ['produce calendar', 'calendar', 'produce', 'harvest', 'crops', 'carrot', 'tomato', 'cabbage', 'vegetables'],
      action: () => {
        setShowSearch(false);
        if (onNavigateToProduceCalendar) {
          onNavigateToProduceCalendar();
        } else {
          onNavigateToFarmManagement?.();
        }
      },
    },
    {
      id: 'crops',
      title: t('farmer.dashboard.menu.cropManagement'),
      subtitle: t('farmer.dashboard.search.cropManagement.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'eco',
      iconBg: P.paleMintBg,
      iconColor: colors.brandGreen,
      keywords: ['crops', 'crop management', 'plants', 'farming', 'zones', 'vegetables', 'yield'],
      action: () => {
        setShowSearch(false);
        if (Platform.OS === 'ios') {
          openCropManagementAfterSearch.current = true;
        } else {
          setShowCropManagementSheet(true);
        }
      },
    },
    {
      id: 'crop-tomato',
      title: t('farmer.dashboard.search.cropTomato.title'),
      subtitle: t('farmer.dashboard.search.cropTomato.subtitle'),
      category: t('farmer.dashboard.search.category.crop'),
      icon: 'agriculture',
      iconBg: P.palePeachBg,
      iconColor: P.deepOrange600,
      keywords: ['tomato', 'tomatoes', 'zone a', 'harvest', 'active crop', 'vegetables'],
      action: () => {
        setShowSearch(false);
        (onNavigateToActiveCrops ?? onNavigateToFarmManagement)?.();
      },
    },
    {
      id: 'crop-carrot',
      title: t('farmer.dashboard.search.cropCarrot.title'),
      subtitle: t('farmer.dashboard.search.cropCarrot.subtitle'),
      category: t('farmer.dashboard.search.category.crop'),
      icon: 'agriculture',
      iconBg: P.paleCreamBg,
      iconColor: P.orange700,
      keywords: ['carrot', 'carrots', 'zone b', 'harvest', 'active crop', 'vegetables'],
      action: () => {
        setShowSearch(false);
        (onNavigateToActiveCrops ?? onNavigateToFarmManagement)?.();
      },
    },
    {
      id: 'certifications',
      title: t('farmer.dashboard.search.certifications.title'),
      subtitle: t('farmer.dashboard.search.certifications.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'shield',
      iconBg: P.paleLavenderBg,
      iconColor: P.green700,
      keywords: ['cert', 'certifications', 'organic', 'certificate', 'compliance', 'standards', 'renewal', 'valid'],
      action: () => {
        setShowSearch(false);
        onNavigateToCertifications?.();
      },
    },
    {
      id: 'weather',
      title: t('farmer.dashboard.search.weather.title'),
      subtitle:
        weatherPlace !== ''
          ? t('farmer.dashboard.search.weather.subtitleWithPlace', { place: weatherPlace })
          : t('farmer.dashboard.search.weather.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'wb_sunny',
      iconBg: P.amber50,
      iconColor: P.orange500,
      keywords: [
        'weather', 'forecast', 'rain', 'humidity', 'climate', 'sun', 'temperature',
        ...weatherPlace.toLowerCase().split(/[\s,]+/).filter((w) => w !== ''),
      ],
      action: () => {
        setShowSearch(false);
        onNavigateToWeather?.();
      },
    },
    {
      id: 'listings',
      title: t('farmer.dashboard.search.listings.title'),
      subtitle: t('farmer.dashboard.search.listings.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'shopping_cart',
      iconBg: P.palePeachBg,
      iconColor: P.deepOrange600,
      keywords: ['market', 'listings', 'produce', 'counter-offer', 'sell', 'orders', 'buyers', 'price', 'rates'],
      action: () => {
        setShowSearch(false);
        onNavigateToListings?.();
      },
    },
    {
      id: 'create-listing',
      title: t('farmer.dashboard.search.createListing.title'),
      subtitle: t('farmer.dashboard.search.createListing.subtitle'),
      category: t('farmer.dashboard.search.category.action'),
      icon: 'assignment',
      iconBg: P.green100,
      iconColor: colors.brandGreen,
      keywords: ['create listing', 'list produce', 'sell', 'add produce', 'post produce', 'offer'],
      action: () => {
        setShowSearch(false);
        onNavigateToCreateListing?.();
      },
    },
    {
      id: 'farm-diary',
      title: t('farmer.dashboard.search.farmDiary.title'),
      subtitle: t('farmer.dashboard.search.farmDiary.subtitle'),
      category: t('farmer.dashboard.search.category.action'),
      icon: 'edit_note',
      iconBg: P.paleMintBg,
      iconColor: colors.brandGreen,
      keywords: ['diary', 'log diary', 'farm diary', 'entry', 'irrigation', 'fertilizer', 'spray', 'activities', 'notes'],
      action: () => {
        setShowSearch(false);
        onNavigateToFarmManagement?.();
      },
    },
    {
      id: 'notifications',
      title: t('farmer.dashboard.search.notifications.title'),
      subtitle: t('farmer.dashboard.search.notifications.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'notifications',
      iconBg: P.palePinkBg,
      iconColor: P.red600,
      keywords: ['notifications', 'alerts', 'messages', 'counter offer', 'updates', 'bell'],
      action: () => {
        setShowSearch(false);
        onNavigateToNotifications?.();
      },
    },
    {
      id: 'profile',
      title: t('farmer.dashboard.search.profile.title'),
      subtitle: t('farmer.dashboard.search.profile.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'person',
      iconBg: P.paleLavenderBg,
      iconColor: P.violetAccent,
      keywords: ['profile', 'account', 'kumar', 'personal details', 'farmer id', 'aadhaar', 'settings', 'phone', 'address'],
      action: () => {
        setShowSearch(false);
        onNavigateToProfile?.();
      },
    },
    {
      id: 'wallet',
      title: t('farmer.dashboard.quickActions.wallet'),
      subtitle: t('farmer.dashboard.search.wallet.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'account_balance_wallet',
      iconBg: P.paleSkyBg,
      iconColor: P.blue700,
      keywords: ['wallet', 'payouts', 'money', 'earnings', 'bank', 'balance', 'rupees', 'settlement'],
      action: () => {
        setShowSearch(false);
        (onNavigateToWallet ?? onNavigateToProfile)?.();
      },
    },
    {
      id: 'audits',
      title: t('farmer.dashboard.search.audits.title'),
      subtitle: t('farmer.dashboard.search.audits.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'calendar_today',
      iconBg: P.paleCreamBg,
      iconColor: P.amber600,
      keywords: ['audit', 'audits', 'inspection', 'rating', 'score', 'inspector', 'compliance'],
      action: () => {
        setShowSearch(false);
        onNavigateToProfile?.();
      },
    },
    {
      id: 'inventory',
      title: t('farmer.dashboard.search.inventory.title'),
      subtitle: t('farmer.dashboard.search.inventory.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'inventory_2',
      iconBg: P.paleSkyBg,
      iconColor: P.blue700,
      keywords: ['inventory', 'tractor', 'equipment', 'tools', 'machinery', 'service', 'supplies', 'seeds', 'farm inventory'],
      action: () => {
        setShowSearch(false);
        (onNavigateToInventory ?? onNavigateToFarmManagement)?.();
      },
    },
    {
      id: 'calendar',
      title: t('farmer.dashboard.menu.calendar'),
      subtitle: t('farmer.dashboard.search.tohfaCalendar.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'calendar_month',
      iconBg: P.paleCreamBg,
      iconColor: P.amber600,
      keywords: ['calendar', 'events', 'market day', 'schedule', 'reminders', 'dates'],
      action: () => {
        setShowSearch(false);
        onNavigateToFarmManagement?.();
      },
    },
    {
      id: 'learning',
      title: t('farmer.dashboard.menu.learning'),
      subtitle: t('farmer.dashboard.search.learningHub.subtitle'),
      category: t('farmer.dashboard.search.category.feature'),
      icon: 'menu_book',
      iconBg: P.palePinkBg,
      iconColor: P.red600,
      keywords: ['learning', 'community', 'groups', 'tutorials', 'hub', 'guides', 'articles', 'education', 'training', 'organic'],
      action: () => {
        setShowSearch(false);
        (onNavigateToLearningHub ?? onNavigateToProfile)?.();
      },
    },
    {
      id: 'counter-offer',
      title: t('farmer.dashboard.search.counterOffer.title'),
      subtitle: t('farmer.dashboard.search.counterOffer.subtitle'),
      category: t('farmer.dashboard.search.category.action'),
      icon: 'warning',
      iconBg: P.palePeachBg,
      iconColor: P.orange900,
      keywords: ['counter-offer', 'offer', 'tomatoes', 'admin', 'review offer', 'deal', 'bid', '42'],
      action: () => {
        setShowSearch(false);
        onNavigateToListings?.();
      },
    },
    // getLocale() is listed below as a dependency (even though it's a read, not a prop/state
    // value) so a locale switch invalidates this memo and the t()-derived title/subtitle/
    // category strings above are recomputed in the new language.
  ], [onNavigateToFarmManagement, onNavigateToCertifications, onNavigateToWeather, onNavigateToListings, onNavigateToCreateListing, onNavigateToNotifications, onNavigateToProfile, onNavigateToLearningHub, onNavigateToWallet, weatherPlace, getLocale()]);

  const filteredSearchItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return searchItems;
    return searchItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
    );
  }, [searchItems, searchQuery]);

  const popularSearches = [
    t('farmer.dashboard.crops.tomato'),
    t('farmer.dashboard.search.certifications.title'),
    t('farmer.weather.title'),
    t('farmer.dashboard.search.popular.listings'),
    t('farmer.dashboard.search.popular.logDiary'),
    t('farmer.dashboard.search.popular.audits'),
  ];

  // Weather has its own, silent load path: a failed or slow weather call
  // must never block or error out the rest of the dashboard, so it is
  // tracked independently rather than joining the Promise.all above. A
  // failure is shown on the weather card itself ("weather not available",
  // with Retry) — never substituted with made-up weather. (The state itself is declared above the
  // search items, which name the farm's village from it.)
  const loadWeather = useCallback(async () => {
    try {
      const res = await getFarmWeather();
      setWeather(res);
      setWeatherFailed(false);
    } catch {
      setWeather(null);
      setWeatherFailed(true);
    }
  }, []);

  const retryWeather = useCallback(() => {
    void loadWeather();
  }, [loadWeather]);

  // The wallet tile, certification card and Active Crops each load on their
  // own (same reason as weather above): a failing or slow call degrades only
  // its widget, never the dashboard. Pull-to-refresh bumps `widgetReloadKey`
  // to re-run them; the AbortController drops a superseded or unmounted load.
  const [widgetReloadKey, setWidgetReloadKey] = useState<number>(0);
  // BR-296: market open/closed card; its own fetch, poll and flip timer (useMarketStatus).
  const market = useMarketStatus(widgetReloadKey);
  const [walletState, setWalletState] = useState<WidgetState<Wallet>>({ kind: 'loading' });
  const [certState, setCertState] = useState<WidgetState<Certification[]>>({ kind: 'loading' });
  const [cropsState, setCropsState] = useState<WidgetState<ActiveFarmCropsResult>>({ kind: 'loading' });
  const [communityState, setCommunityState] = useState<
    WidgetState<{ groupsCount: number; resourcesCount: number }>
  >({ kind: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      listGroups(controller.signal),
      listArticles(controller.signal),
      listVideos(controller.signal),
      listTrainings(controller.signal),
    ])
      .then(([groupsRes, articlesRes, videosRes, trainingsRes]) => {
        if (controller.signal.aborted) return;
        const groupsCount = groupsRes.total ?? groupsRes.items.length;
        const resourcesCount =
          (articlesRes.total ?? articlesRes.items.length) +
          (videosRes.total ?? videosRes.items.length) +
          (trainingsRes.total ?? trainingsRes.items.length);
        setCommunityState({
          kind: 'ready',
          data: { groupsCount, resourcesCount },
        });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setCommunityState({ kind: 'error', error: err });
      });
    return () => controller.abort();
  }, [widgetReloadKey]);

  // Header "Wallet" tile: GET /wallets/me (BR-36, own wallet only). getMyWallet
  // takes no signal, so the controller only drops a superseded or unmounted result.
  useEffect(() => {
    const controller = new AbortController();
    getMyWallet()
      .then((res) => {
        if (!controller.signal.aborted) setWalletState({ kind: 'ready', data: res });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setWalletState({ kind: 'error', error: err });
      });
    return () => controller.abort();
  }, [widgetReloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    listDailyTips(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTipsState({ kind: 'ready', items: res.items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setTipsState({ kind: 'error' });
      });
    return () => controller.abort();
  }, [widgetReloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    listAllMyCertifications(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setCertState({ kind: 'ready', data: items });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setCertState({ kind: 'error', error: err });
      });
    return () => controller.abort();
  }, [widgetReloadKey]);

  useEffect(() => {
    const controller = new AbortController();
    listAllActiveFarmCrops(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setCropsState({ kind: 'ready', data: result });
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setCropsState({ kind: 'error', error: err });
      });
    return () => controller.abort();
  }, [widgetReloadKey]);

  // Header "Upcoming Harvest" card: the GROWING crop harvested soonest (same crop load as Active Crops).
  const nextHarvest = cropsState.kind === 'ready' ? selectNextHarvest(cropsState.data, new Date()) : null;
  // Header "Earned This Month" card (BR-354): its own load; a failure leaves the dash, never a guess.
  const earningsState = useMyEarnings(widgetReloadKey);

  // "Today's max price" row (BR-07): the fair-price ceiling of that same next-harvest crop (GET
  // /fair-prices?cropId=, keyed by crop_master id). It left the header when the design gave that slot
  // to Earned This Month (2026-12-23) and now sits as a small row under the weather card. Fetched once
  // per crop and on pull-to-refresh; the row is simply absent until there is a ceiling to show.
  const nextHarvestCropMasterId = nextHarvest?.entry.crop.cropMasterId ?? null;
  const [ceilingState, setCeilingState] = useState<{ cropMasterId: string; price: Money | null } | null>(null);

  useEffect(() => {
    if (nextHarvestCropMasterId === null) return;
    const controller = new AbortController();
    getFairPriceCeilings(nextHarvestCropMasterId, undefined, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setCeilingState({
          cropMasterId: nextHarvestCropMasterId,
          price: selectTileCeiling(res.items, nextHarvestCropMasterId),
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setCeilingState({ cropMasterId: nextHarvestCropMasterId, price: null });
      });
    return () => controller.abort();
  }, [nextHarvestCropMasterId, widgetReloadKey]);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [profileRes, configRes, counterOfferRes, notifRes] = await Promise.allSettled([
        getMyFarmerProfile(),
        getSystemConfig(),
        getMyListings('COUNTER_OFFERED'),
        listNotifications({ limit: 1 }),
      ]);

      if (profileRes.status === 'fulfilled' && profileRes.value) {
        setProfile(profileRes.value);
      } else {
        setProfile({
          id: 'farmer-default',
          tohfaFarmerId: 'TOHFA-F-2026-0001',
          fullName: '—',
          mobile: '—',
          aadhaarLast4: '—',
          kycStatus: 'VERIFIED',
          subscriptionTier: 'PAID',
          isMarketBlocked: false,
        });
      }

      if (configRes.status === 'fulfilled' && configRes.value) {
        setWarningThreshold(configRes.value.certExpiryWarningDays);
      }

      if (counterOfferRes.status === 'fulfilled' && counterOfferRes.value?.items) {
        setCounterOfferListings(counterOfferRes.value.items);
      } else {
        setCounterOfferListings([]);
      }

      if (notifRes.status === 'fulfilled' && notifRes.value && typeof notifRes.value.unreadCount === 'number') {
        setUnreadNotificationCount(notifRes.value.unreadCount);
      }
    } catch {
      setProfile((prev) => prev ?? {
        id: 'farmer-default',
        tohfaFarmerId: 'TOHFA-F-2026-0001',
        fullName: '—',
        mobile: '—',
        aadhaarLast4: '—',
        kycStatus: 'VERIFIED',
        subscriptionTier: 'PAID',
        isMarketBlocked: false,
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    void loadWeather();
  }, [loadWeather]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadData();
    void loadWeather();
    setWidgetReloadKey((key) => key + 1);
  }, [loadData, loadWeather]);

  if (loading) {
    return (
      <SafeAreaView style={styles.screen}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={P.deepGreen} />
        <View style={styles.skeletonContainer}>
          <Skeleton height={28} width="60%" style={styles.skeletonItem} />
          <Skeleton height={18} width="35%" style={styles.skeletonItem} />
          <Skeleton height={140} width="100%" style={styles.skeletonCard} />
          <Skeleton height={180} width="100%" style={styles.skeletonCard} />
        </View>
      </SafeAreaView>
    );
  }

  if (error && !profile) {
    return (
      <SafeAreaView style={styles.screen}>
        <ScreenStatusBar barStyle="light-content" backgroundColor={P.deepGreen} />
        <ErrorState
          error={error}
          onRetry={() => {
            setLoading(true);
            void loadData();
          }}
        />
      </SafeAreaView>
    );
  }

  const now = new Date();

  // Certification: real list or nothing -- never demo certificates. The card
  // and the market-access banner both derive from summarizeCertifications (the
  // banner via evalMarketBlock). While the list loads or after it fails
  // (`certs` undefined), the block check falls back to the server's own
  // `profile.isMarketBlocked`.
  const certs = certState.kind === 'ready' ? certState.data : undefined;
  const certSummary = certs !== undefined ? summarizeCertifications(certs, warningThreshold) : null;
  const marketBlockState = evalMarketBlock(profile ?? {}, certs);

  const tileCeiling =
    ceilingState !== null && ceilingState.cropMasterId === nextHarvestCropMasterId ? ceilingState.price : null;
  const balance = walletState.kind === 'ready' ? walletBalance(walletState.data) : null;
  const walletTileValue = balance !== null ? headerAmount(balance) : '—';
  const earned = earningsState.kind === 'ready' ? earningsView(earningsState.data) : null;
  const earnedValue = earned !== null ? headerAmount(earned.amount) : '—';
  const earnedChange = earned?.change ?? null;
  // BR-354d (user decision 2026-12-23): when earnings loaded with null percentChange (lastMonth = 0),
  // show a neutral 0.0% fallback pill + "vs last month" caption; hide both when the load failed.
  const earnedDisplayChange: NonNullable<EarningsView['change']> | null =
    earned !== null ? (earnedChange ?? { direction: 'flat', percent: '0.0' }) : null;
  const headerIconSize = typography.bodySmall;
  const harvestIconColor = P.twGreen400;
  const financeIconColor = P.gold;
  const headerTiles: HeaderTile[] = [
    {
      key: 'harvest',
      icon: <HeaderSproutIcon size={headerIconSize} color={harvestIconColor} />,
      label: t('farmer.dashboard.header.nextHarvestLabel'),
      value: nextHarvest !== null ? nextHarvest.entry.crop.cropName : '—',
      a11yValue: nextHarvestValue(nextHarvest),
      chip: nextHarvest !== null ? { text: nextHarvestChip(nextHarvest), icon: 'calendar_today', tone: 'positive' } : null,
      caption: null,
      onPress: () =>
        nextHarvest !== null && onNavigateToCropDetail
          ? onNavigateToCropDetail(toActiveCropData(nextHarvest.entry.crop, nextHarvest.entry.plot))
          : (onNavigateToActiveCrops ?? onNavigateToProduceCalendar)?.(),
    },
    {
      key: 'earned',
      icon: <HeaderCoinsIcon size={headerIconSize} color={financeIconColor} />,
      label: t('farmer.dashboard.header.earnedLabel'),
      value: earnedValue,
      a11yValue:
        earnedDisplayChange !== null
          ? t('farmer.dashboard.header.earnedA11yValue', { amount: earnedValue, change: earnedChangeText(earnedDisplayChange) })
          : earnedValue,
      chip:
        earnedDisplayChange !== null
          ? {
              text: earnedChangeText(earnedDisplayChange),
              icon: earnedDisplayChange.direction === 'down' ? 'arrow_downward' : 'arrow_upward',
              tone:
                earnedDisplayChange.direction === 'up'
                  ? 'positive'
                  : earnedDisplayChange.direction === 'down'
                    ? 'negative'
                    : 'neutral',
            }
          : null,
      caption: earnedDisplayChange !== null ? t('farmer.dashboard.header.earnedVsLastMonth') : null,
      onPress: onNavigateToWallet,
    },
    {
      key: 'wallet',
      icon: <HeaderWalletIcon size={headerIconSize} color={financeIconColor} />,
      label: t('farmer.dashboard.header.walletLabel'),
      value: walletTileValue,
      a11yValue: walletTileValue,
      chip:
        balance !== null && walletState.kind === 'ready'
          ? walletState.data.status === 'FROZEN'
            ? {
                text: t('farmer.dashboard.header.walletChipFrozen'),
                icon: 'block',
                tone: 'negative',
              }
            : {
                text: t('farmer.dashboard.header.walletChipAvailable'),
                icon: 'verified',
                tone: 'positive',
              }
          : null,
      caption: null,
      onPress: onNavigateToWallet,
    },
  ];

  const cropPreview =
    cropsState.kind === 'ready' ? selectCropPreview(cropsState.data, DASHBOARD_CROP_PREVIEW_LIMIT) : null;

  // BR-10/BR-11: only an offer the server still reports as PENDING is
  // actionable; the soonest-expiring one is surfaced. Expiries go through
  // parseServerTime (Postgres text timestamps are NaN to `new Date` on Hermes).
  const nowMs = Date.now();
  // Null when nothing is respondable: the alert card is then not rendered at all.
  const urgentCounterOffer = counterOfferAlert(counterOfferListings, nowMs);

  // Crop Milestones tile (owner 2026-12-14), built from the same crop load as Active Crops -- no request of
  // its own. No crop (or not loaded) -> the Crop Management popup; one -> its milestones; several -> the farmer
  // chooses in a picker listing every active crop in the home crop-card order (in the ground first,
  // nearest harvest first). Several crops never auto-open one: "it takes me to cabbage directly".
  const milestonesEntries =
    cropsState.kind === 'ready' ? selectCropPreview(cropsState.data, cropsState.data.items.length).shown : [];
  const openMilestonesOf = (entry: PlotFarmCrop): void => {
    onNavigateToCropMilestones?.(toActiveCropData(entry.crop, entry.plot));
  };
  const openCropMilestones = (): void => {
    const [firstCrop] = milestonesEntries;
    if (firstCrop === undefined || !onNavigateToCropMilestones) {
      setShowCropManagementSheet(true);
    } else if (milestonesEntries.length === 1) {
      openMilestonesOf(firstCrop);
    } else {
      setShowMilestonesPicker(true);
    }
  };
  const milestonesPickerRows: CropMilestonesPickerRow[] = milestonesEntries.map((entry) => {
    const view = cropCardView(entry, now);
    return {
      id: view.id,
      name: view.name,
      plotLine: pickerPlotLine(view, entry.crop.plantedOn),
      // Owner 2026-12-14: a planned crop is marked with the farmer app's crop-status wording ("Planned").
      statusLabel: view.status === 'PLANNED' ? plantingStatusLabel(view.status) : null,
      // Owner 2026-12-14 follow-up (BR-254: completing the first milestone is what starts a crop GROWING): a
      // planned crop has no running harvest clock (its expected date is only a default guess), so the picker
      // says it has not started instead of counting down. Growing crops keep the home card's harvest text.
      statusText: view.status === 'PLANNED' ? t('farmer.dashboard.crops.plannedNotStarted') : cropHarvestText(view),
      statusColor: view.status === 'GROWING' ? colors.brandGreen : P.blue700,
      imageUrl: entry.crop.cropImageUrl,
    };
  });
  const pickMilestonesCrop = (cropId: string): void => {
    setShowMilestonesPicker(false);
    const picked = milestonesEntries.find((entry) => entry.crop.id === cropId);
    if (picked !== undefined) openMilestonesOf(picked);
  };

  // BR-296: null while loading, on error, or when open with nothing scheduled.
  const marketModel = marketStatusCard(market.state.kind === 'ready' ? market.state.data : null, market.nowMs);
  const marketText = marketModel === null ? null : marketCardText(marketModel);

  return (
    <SafeAreaView style={styles.screen}>
      {/* The status bar strip takes the header's own green, so the top of the screen is one colour (without this the
          app's default status-bar green showed as a lighter band above the header). */}
      <ScreenStatusBar barStyle="light-content" backgroundColor={P.deepGreen} />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
      >
        {/* Header Section (Green Background) */}
        <View style={styles.headerBackground}>
          <View style={styles.headerTopRow}>
            <TouchableOpacity
              style={styles.profileRow}
              onPress={onNavigateToProfile}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.profile.title')}
            >
              <FarmerInitialsAvatar
                name={profile?.fullName}
                photoUrl={profile?.photoUrl}
                style={styles.profileImageContainer}
                textStyle={styles.profileAvatarInitials}
                iconSize={24}
                iconColor={P.deepGreen}
              />
              <View>
                <Text style={styles.greetingText}>{t(getGreetingKey())}</Text>
                {(() => {
                  const { base, suffix } = splitNameSuffix(profile?.fullName ?? '—');
                  return (
                    <Text style={styles.nameText}>
                      {base}
                      {suffix ? <Text style={styles.nameSuffixText}> {suffix}</Text> : null}
                    </Text>
                  );
                })()}
              </View>
            </TouchableOpacity>
            <View style={styles.headerActions}>
              <TouchableOpacity
                style={styles.headerIconButton}
                onPress={() => setShowSearch(true)}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.dashboard.header.search')}
              >
                <HeaderSearchIcon size={19} color={colors.white} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.headerIconButton}
                onPress={onNavigateToNotifications}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.dashboard.header.notifications')}
              >
                <HeaderBellIcon size={19} color={colors.white} />
                {unreadNotificationCount > 0 && <View style={styles.notificationDot} />}
              </TouchableOpacity>
            </View>
          </View>

          {/* Header Mini Cards (design 2026-12-23): the next harvest, this month's earnings (BR-354), the wallet. */}
          <View style={styles.headerCardsRow} testID="farmer-dashboard-header-cards">
            {headerTiles.map((tile) => (
              <TouchableOpacity
                key={tile.key}
                testID={`farmer-dashboard-tile-${tile.key}`}
                style={[styles.headerMiniCard, tile.key === 'harvest' ? styles.headerMiniCardWide : null]}
                onPress={tile.onPress}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t('farmer.dashboard.header.tileA11y', {
                  label: tile.label,
                  value: tile.a11yValue,
                })}
              >
                <View style={styles.miniCardLabelRow}>
                  {tile.icon}
                  {/* One line as designed; a longer (Tamil) label shrinks a little rather than wrapping. */}
                  <Text
                    testID={`farmer-dashboard-tile-${tile.key}-label`}
                    style={styles.miniCardTitle}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.75}
                  >
                    {tile.label}
                  </Text>
                </View>
                {/* One line that shrinks to fit (₹ 12,34,567.89 on a 360dp phone), so the value never wraps.
                    All three cards align their label row, value row, and bottom chip cleanly. */}
                <Text
                  testID={`farmer-dashboard-tile-${tile.key}-value`}
                  style={[styles.miniCardValue, tile.key === 'harvest' ? styles.miniCardValueName : null]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {tile.value}
                </Text>
                {tile.chip !== null ? (
                  <View
                    style={[
                      styles.miniCardChip,
                      tile.caption === null ? styles.miniCardChipBottom : null,
                      tile.chip.tone === 'negative'
                        ? styles.miniCardChipNegative
                        : tile.chip.tone === 'neutral'
                          ? styles.miniCardChipNeutral
                          : null,
                    ]}
                    testID={`farmer-dashboard-tile-${tile.key}-chip`}
                  >
                    {tile.chip.tone !== 'neutral' || tile.key === 'harvest' ? (
                      <Icon
                        name={tile.chip.icon}
                        size={typography.bodySmall}
                        color={tile.chip.tone === 'negative' ? colors.danger : P.deepGreen}
                      />
                    ) : null}
                    <Text
                      testID={`farmer-dashboard-tile-${tile.key}-meta`}
                      style={[styles.miniCardChipText, tile.chip.tone === 'negative' ? styles.miniCardChipTextNegative : null]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {tile.chip.text}
                    </Text>
                  </View>
                ) : null}
                {tile.caption !== null ? (
                  <Text
                    testID={`farmer-dashboard-tile-${tile.key}-caption`}
                    style={styles.miniCardCaption}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                  >
                    {tile.caption}
                  </Text>
                ) : null}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Main Content Area */}
        <View style={styles.mainContent}>
          {/* Animated Google-style Day/Night Weather Card */}
          <FarmerHomeWeatherCard
            weather={weather}
            onNavigateToWeather={onNavigateToWeather}
            unavailable={weatherFailed}
            onRetry={retryWeather}
          />

          {/* BR-07: today's fair-price ceiling for the next-harvest crop; tap opens Create listing. */}
          {nextHarvest !== null && tileCeiling !== null ? (
            <TouchableOpacity
              style={styles.maxPriceRow}
              onPress={onNavigateToCreateListing}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.header.tileA11y', {
                label: t('farmer.dashboard.header.maxPriceLabel'),
                value: `${nextHarvest.entry.crop.cropName} ${pricePerKgLabel(tileCeiling)}`,
              })}
              testID="farmer-dashboard-max-price"
            >
              <View style={[styles.gridIconCircle, styles.maxPriceIcon]}>
                <Icon name="shopping_cart" size={typography.bodyLarge} color={colors.brandGreen} />
              </View>
              <View style={styles.maxPriceText}>
                <Text style={styles.maxPriceLabel} numberOfLines={1}>
                  {t('farmer.dashboard.header.maxPriceLabel')}
                </Text>
                <Text style={styles.maxPriceCrop} numberOfLines={1}>
                  {nextHarvest.entry.crop.cropName}
                </Text>
              </View>
              <Text style={styles.maxPriceValue} numberOfLines={1} testID="farmer-dashboard-max-price-value">
                {pricePerKgLabel(tileCeiling)}
              </Text>
            </TouchableOpacity>
          ) : null}

          {/* BR-296: market closed / scheduled close, set by the Super Admin's Market Control. */}
          {marketModel !== null && marketText !== null ? (
            <View
              style={[styles.alertCard, marketModel.kind === 'CLOSED' ? { backgroundColor: P.palePinkBg } : null]}
              accessible
              accessibilityRole={marketModel.kind === 'CLOSED' ? 'alert' : 'summary'}
              accessibilityLabel={marketText.accessibilityLabel}
              accessibilityLiveRegion={marketModel.kind === 'CLOSED' ? 'assertive' : 'polite'}
              testID="farmer-dashboard-market-status"
            >
              <Icon
                name={marketModel.kind === 'CLOSED' ? 'storefront' : 'schedule'}
                size={24}
                color={marketModel.kind === 'CLOSED' ? colors.danger : P.orange900}
              />
              <View style={styles.alertContent}>
                <Text style={[styles.alertTitle, marketModel.kind === 'CLOSED' ? { color: colors.danger } : null]}>
                  {marketText.title}
                </Text>
                {marketText.lines.map((line) => (
                  <Text key={line} style={styles.alertMessage}>
                    {line}
                  </Text>
                ))}
              </View>
            </View>
          ) : null}

          {/* BR-01/BR-02: certificate banner. The blocked state comes from
              evalMarketBlock, which shares summarizeCertifications with the
              Certifications grid card: a farmer with any verified, unexpired certificate
              is never shown as blocked by other expired/pending ones. */}
          {marketBlockState.isBlocked && marketBlockState.titleKey && marketBlockState.messageKey ? (
            <View style={[styles.alertCard, { backgroundColor: P.palePinkBg }]}>
              <Icon name="block" size={24} color={colors.danger} />
              <View style={styles.alertContent}>
                <Text style={[styles.alertTitle, { color: colors.danger }]}>
                  {t(marketBlockState.titleKey as TranslationKey)}
                </Text>
                <Text style={styles.alertMessage}>
                  {t(marketBlockState.messageKey as TranslationKey)}
                </Text>
                {marketBlockState.reason === 'CERT_EXPIRED' ? (
                  <TouchableOpacity onPress={onNavigateToCertifications}>
                    <Text style={styles.alertAction}>{t('farmer.dashboard.banner.renewAction')} {'>'}</Text>
                  </TouchableOpacity>
                ) : marketBlockState.reason === 'CERT_MISSING' ? (
                  // BR-02: no certificate, or only rejected ones -- the way
                  // back is adding one (Certifications screen -> Add).
                  <TouchableOpacity onPress={onNavigateToCertifications}>
                    <Text style={styles.alertAction}>{t('farmer.dashboard.banner.addCertAction')} {'>'}</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ) : certSummary?.kind === 'expiring' ? (
            <View style={styles.alertCard}>
              <Icon name="warning" size={24} color={P.orange900} />
              <View style={styles.alertContent}>
                <Text style={styles.alertTitle}>{t('farmer.dashboard.banner.certExpiringTitle')}</Text>
                <Text style={styles.alertMessage}>
                  {t('farmer.certifications.daysLeft', { days: certSummary.days })}
                </Text>
                <TouchableOpacity onPress={onNavigateToCertifications}>
                  <Text style={styles.alertAction}>{t('farmer.dashboard.banner.renewAction')} {'>'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* BR-10: counter-offer alert, only for a real respondable PENDING offer. */}
          {urgentCounterOffer ? (
            <TouchableOpacity
              style={styles.alertCard}
              activeOpacity={0.85}
              onPress={() => onNavigateToCounterOffer?.(urgentCounterOffer.listing)}
            >
              <Icon name="warning" size={24} color={P.orange900} />
              <View style={styles.alertContent}>
                <Text style={styles.alertTitle}>{t('farmer.dashboard.alerts.counterOfferTitle')}</Text>
                <Text style={styles.alertMessage}>
                  {urgentCounterOffer.pricePerKg !== null
                    ? t('farmer.dashboard.alerts.counterOfferBody', {
                        price: pricePerKgLabel(urgentCounterOffer.pricePerKg),
                        crop: urgentCounterOffer.cropName,
                      })
                    : t('farmer.dashboard.alerts.counterOfferBodyNoPrice', { crop: urgentCounterOffer.cropName })}
                </Text>
                <View style={{ marginTop: 4 }}>
                  <Text style={styles.alertAction}>{t('farmer.dashboard.alerts.counterOfferAction')} {'>'}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ) : null}

          {/* Grid Menu */}
          <View style={styles.gridContainer}>
            <TouchableOpacity
              style={styles.gridCard}
              onPress={() => setShowCropManagementSheet(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.menu.cropManagement')}
            >
              <View style={[styles.gridIconCircle, { backgroundColor: P.paleMintBg }]}>
                <Icon name="eco" size={20} color={colors.brandGreen} />
              </View>
              <Text style={styles.gridTitle}>{t('farmer.dashboard.menu.cropManagement')}</Text>
              {/* Real active-crop count (same load as Active Crops below). The design's
                  "· diary due" suffix is dropped: no endpoint reports a due diary entry. */}
              <Text style={styles.gridSubtitle}>
                {cropPreview ? cropCountSubtitle(cropPreview.total, cropPreview.totalIsExact) : '—'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.gridCard} onPress={onNavigateToCertifications}>
              <View style={[styles.gridIconCircle, { backgroundColor: P.paleLavenderBg }]}>
                <Icon name="verified" size={20} color={P.violetAccent} />
              </View>
              <Text style={styles.gridTitle}>{t('farmer.dashboard.menu.certifications')}</Text>
              <Text style={styles.gridSubtitle}>{certSummary ? certGridSubtitle(certSummary) : '—'}</Text>
            </TouchableOpacity>
            {/* Owner 2026-12-14: replaces the Marketing tile, which opened the same screen as the bottom-bar
                Market tab. Count is the Active Crops load above. */}
            <TouchableOpacity
              style={styles.gridCard}
              onPress={openCropMilestones}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.menu.milestones')}
              testID="dashboard.cropMilestonesCard"
            >
              <View style={[styles.gridIconCircle, { backgroundColor: P.palePeachBg }]}>
                <FlagMilestoneIcon size={20} color={P.deepOrange600} />
              </View>
              <Text style={styles.gridTitle}>{t('farmer.dashboard.menu.milestones')}</Text>
              <Text style={styles.gridSubtitle}>{cropPreview ? milestonesSubtitle(cropPreview.total) : '—'}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.gridCard}
              onPress={onNavigateToInventory}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.menu.inventory')}
            >
              <View style={[styles.gridIconCircle, { backgroundColor: P.paleSkyBg }]}>
                <Icon name="inventory_2" size={20} color={P.blue700} />
              </View>
              <Text style={styles.gridTitle}>{t('farmer.dashboard.menu.inventory')}</Text>
              {/* No endpoint reports inventory status, so a neutral description -- never a fake "service due". */}
              <Text style={styles.gridSubtitle}>{t('farmer.dashboard.menu.inventoryDescription')}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.gridCard} onPress={onNavigateToTohfaCalendar}>
              <View style={[styles.gridIconCircle, { backgroundColor: P.paleCreamBg }]}>
                <Icon name="calendar_month" size={20} color={P.amber600} />
              </View>
              <Text style={styles.gridTitle}>{t('farmer.dashboard.menu.calendar')}</Text>
              <Text style={styles.gridSubtitle}>{t('farmer.dashboard.menu.calendarDescription')}</Text>
            </TouchableOpacity>

            {/* Community / Learning Hub: live groups & resources count from /farmers/me/learning/* -- never an invented count. */}
            <TouchableOpacity
              style={styles.gridCard}
              onPress={onNavigateToLearningHub}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.menu.learning')}
              testID="dashboard.communityCard"
            >
              <View style={[styles.gridIconCircle, { backgroundColor: P.palePinkBg }]}>
                <Icon name="menu_book" size={20} color={P.red600} />
              </View>
              {communityState.kind === 'ready' && communityState.data.groupsCount > 0 && (
                <View style={styles.badgeContainer} testID="dashboard.communityBadge">
                  <Text style={styles.badgeText}>{communityState.data.groupsCount}</Text>
                </View>
              )}
              <Text style={styles.gridTitle}>{t('farmer.dashboard.menu.learning')}</Text>
              <Text style={styles.gridSubtitle}>
                {communityState.kind === 'ready'
                  ? t('farmer.dashboard.menu.communitySubtitle', {
                      groups: communityState.data.groupsCount,
                      resources: communityState.data.resourcesCount,
                    })
                  : '—'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Active Crops: real GROWING/PLANNED crops across every plot (listAllActiveFarmCrops); the first few here, the rest via "View all". */}
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>{t('farmer.dashboard.crops.title')}</Text>
            <TouchableOpacity
              style={styles.viewAllButton}
              onPress={onNavigateToActiveCrops ?? onNavigateToProduceCalendar}
              activeOpacity={0.75}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.crops.viewAll')}
            >
              <Text style={styles.viewAllText}>{t('farmer.dashboard.crops.viewAll')} {'>'}</Text>
            </TouchableOpacity>
          </View>
          {/* The empty state sits OUTSIDE the horizontal ScrollView: a compact
              EmptyState stretches to its parent's width, which a horizontal
              scroller does not constrain. */}
          {cropsState.kind !== 'loading' &&
          cropsState.kind !== 'error' &&
          (cropPreview === null || cropPreview.shown.length === 0) ? (
            <EmptyState
              variant="compact"
              iconName="eco"
              title={t('farmer.crops.activeCrops.emptyTitle')}
              message={t('farmer.dashboard.crops.emptyMessage')}
              testID="dashboard.crops.empty"
              style={styles.cropsEmptyState}
              {...(onNavigateToNewCrop
                ? {
                    action: {
                      label: t('farmer.dashboard.crops.emptyAction'),
                      onPress: onNavigateToNewCrop,
                      testID: 'dashboard.crops.addCrop',
                    },
                  }
                : {})}
            />
          ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.cropsScroll}
            contentContainerStyle={styles.cropsScrollContent}
          >
            {cropsState.kind === 'loading' ? (
              Array.from({ length: DASHBOARD_CROP_PREVIEW_LIMIT }, (_, i) => (
                <Skeleton key={i} width={176} height={210} borderRadius={radius.xl} style={styles.cropSkeleton} />
              ))
            ) : cropsState.kind === 'error' ? (
              <Text style={styles.cropsStatusText}>{t('farmer.dashboard.crops.loadError')}</Text>
            ) : cropPreview !== null && cropPreview.shown.length > 0 ? (
              cropPreview.shown.map((entry) => {
                const view = cropCardView(entry, now);
                const accent = view.status === 'GROWING' ? colors.brandGreen : P.blue700;
                return (
                  <TouchableOpacity
                    key={view.id}
                    style={styles.cropCard}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={view.name}
                    onPress={() =>
                      onNavigateToCropDetail
                        ? onNavigateToCropDetail(toActiveCropData(entry.crop, entry.plot))
                        : (onNavigateToActiveCrops ?? onNavigateToProduceCalendar)?.()
                    }
                  >
                    {/* The crop type's own picture (BR-263) sits whole on the neutral tile; a crop without one, or whose
                        picture failed to load, shows the empty tile (never a bundled stock photo). */}
                    <View style={styles.cropImagePlaceholder}>
                      <CropThumb
                        uri={entry.crop.cropImageUrl}
                        label={view.name}
                        style={styles.cropPictureContain}
                        fallback={null}
                      />
                    </View>
                    {/* Owner 2026-12-14 (BR-254: the first milestone starts a crop Growing): a PLANNED crop has not
                        started, so it gets the picker's "Planned" pill, its planting date instead of an age, and
                        the not-started line instead of a harvest countdown. Growing cards are unchanged. */}
                    <View style={styles.cropInfo}>
                      {view.status === 'PLANNED' ? (
                        <View style={styles.cropNameLine}>
                          <Text style={[styles.cropName, styles.cropNameBesidePill]} numberOfLines={1}>{view.name}</Text>
                          <View style={styles.cropStatusPill}>
                            <Text style={styles.cropStatusPillText} numberOfLines={1}>
                              {plantingStatusLabel(view.status)}
                            </Text>
                          </View>
                        </View>
                      ) : (
                        <Text style={styles.cropName} numberOfLines={1}>{view.name}</Text>
                      )}
                      <Text style={styles.cropDetail} numberOfLines={1}>
                        {view.status === 'PLANNED'
                          ? pickerPlotLine(view, entry.crop.plantedOn)
                          : view.daysOld === null
                            ? view.plotName
                            : t('farmer.dashboard.crops.plotLine', { plot: view.plotName, days: view.daysOld })}
                      </Text>
                      <Text style={[styles.cropHarvest, { color: accent }]} numberOfLines={1}>
                        {view.status === 'PLANNED' ? t('farmer.dashboard.crops.plannedNotStarted') : cropHarvestText(view)}
                      </Text>
                      <View style={styles.progressBarBg}>
                        <View
                          style={[styles.progressBarFill, { width: `${view.progressPercent ?? 0}%`, backgroundColor: accent }]}
                        />
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })
            ) : null}
          </ScrollView>
          )}

          {/* Action Buttons */}
          <View style={styles.actionButtonsRow}>
            <TouchableOpacity style={styles.actionButton} onPress={onNavigateToFairPrices}>
              <Icon name="trending_up" size={22} color={colors.brandGreen} style={styles.actionButtonIcon} />
              <Text style={styles.actionButtonText}>{t('farmer.dashboard.quickActions.fairPrices')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.actionButton} onPress={onNavigateToAttendance}>
              <Icon name="groups" size={22} color={colors.brandGreen} style={styles.actionButtonIcon} />
              <Text style={styles.actionButtonText}>{t('farmer.dashboard.quickActions.attendance')}</Text>
            </TouchableOpacity>
          </View>

          {/* Tip of the Day: a swipeable pager of the admin's tips (GET /farmers/me/daily-tips), or the three
              built-in tips while loading, on error or when there are none. Each page is exactly the container's
              width so pagingEnabled snaps one tip at a time. */}
          <View
            testID="farmer-dashboard-tip-pager"
            onLayout={(e) => setTipWidth(e.nativeEvent.layout.width)}
          >
            {tipWidth > 0 ? (
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) =>
                  setTipIndex(Math.round(e.nativeEvent.contentOffset.x / tipWidth))
                }
              >
                {tipPages.map((k) => (
                  <View key={k.key} style={[styles.tipPage, { width: tipWidth }]}>
                    <View style={styles.tipCard}>
                      {/* The tip's own uploaded picture only. No picture (or one that failed to load) means no image
                          tile at all -- never a placeholder glyph, and BR-324 allows no bundled stock pictures. */}
                      {k.kind === 'server' && k.imageUrl !== null && !failedTipImages.has(k.key) ? (
                        <Image
                          testID="farmer-dashboard-tip-image"
                          source={{ uri: k.imageUrl }}
                          style={styles.tipPicture}
                          resizeMode="cover"
                          accessibilityElementsHidden
                          importantForAccessibility="no"
                          onError={() => setFailedTipImages((prev) => new Set(prev).add(k.key))}
                        />
                      ) : null}
                      <View style={styles.tipBody}>
                        <View style={styles.tipBadge}>
                          <Text style={styles.tipBadgeText}>{t('farmer.dashboard.tip.badge')}</Text>
                        </View>
                        <Text style={styles.tipTitle}>{k.kind === 'static' ? t(k.titleKey as TranslationKey) : k.title}</Text>
                        <Text style={styles.tipText}>{k.kind === 'static' ? t(k.bodyKey as TranslationKey) : k.body}</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </ScrollView>
            ) : null}
            <View style={styles.tipDots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {tipPages.map((k, n) => (
                <View key={k.key} style={[styles.tipDot, n === activeTipIndex ? styles.tipDotActive : null]} />
              ))}
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Search Modal */}
      <Modal
        visible={showSearch}
        animationType="slide"
        transparent={false}
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => setShowSearch(false)}
        onDismiss={() => {
          if (openCropManagementAfterSearch.current) {
            openCropManagementAfterSearch.current = false;
            setShowCropManagementSheet(true);
          }
        }}
      >
        <ModalSafeArea style={styles.searchModalScreen}>
          {/* Search Header */}
          <View style={styles.searchHeader}>
            <View style={styles.searchInputContainer}>
              <Icon name="search" size={20} color={P.twGray400} />
              <TextInput
                style={styles.searchInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder={`${t('farmer.dashboard.header.search')} ${t('farmer.dashboard.search.placeholderSuffix')}`}
                placeholderTextColor={P.twGray400}
                autoFocus={true}
                returnKeyType="search"
                maxLength={SEARCH_MAX_LENGTH}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => setSearchQuery('')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityLabel={t('farmer.dashboard.search.clearA11y')}
                >
                  <Icon name="close" size={18} color={P.twGray500} />
                </TouchableOpacity>
              )}
            </View>
            <TouchableOpacity
              style={styles.searchCancelBtn}
              onPress={() => {
                setShowSearch(false);
                setSearchQuery('');
              }}
              accessibilityRole="button"
              accessibilityLabel={t('farmer.dashboard.search.cancelA11y')}
            >
              <Text style={styles.searchCancelText}>{t('farmer.common.cancel')}</Text>
            </TouchableOpacity>
          </View>

          {/* Quick Suggestions when query is empty */}
          {searchQuery.trim().length === 0 && (
            <View style={styles.searchSuggestionsRow}>
              <Text style={styles.searchSuggestionsLabel}>{t('farmer.dashboard.search.popularLabel')}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.searchPillsContainer}>
                {popularSearches.map((term) => (
                  <TouchableOpacity
                    key={term}
                    style={styles.searchPill}
                    onPress={() => setSearchQuery(term)}
                  >
                    <Text style={styles.searchPillText}>{term}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Search Results List */}
          <FlatList
            data={filteredSearchItems}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.searchResultsList}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.searchResultItem}
                onPress={item.action}
                activeOpacity={0.7}
              >
                <View style={[styles.searchResultIconCircle, { backgroundColor: item.iconBg }]}>
                  <Icon name={item.icon} size={22} color={item.iconColor} />
                </View>
                <View style={styles.searchResultContent}>
                  <View style={styles.searchResultTitleRow}>
                    <Text style={styles.searchResultTitle}>{item.title}</Text>
                    <View style={styles.searchCategoryBadge}>
                      <Text style={styles.searchCategoryText}>{item.category}</Text>
                    </View>
                  </View>
                  <Text style={styles.searchResultSubtitle}>{item.subtitle}</Text>
                </View>
                <Icon name="chevron_right" size={20} color={P.twGray400} />
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <EmptyState
                iconName="search"
                message={t('farmer.dashboard.search.emptySubtitle', { query: searchQuery })}
                testID="dashboard.search.empty"
                title={t('farmer.dashboard.search.emptyTitle')}
                variant="screen"
              />
            }
          />
        </ModalSafeArea>
      </Modal>

      <CropMilestonesPickerModal
        visible={showMilestonesPicker}
        rows={milestonesPickerRows}
        onSelect={pickMilestonesCrop}
        onClose={() => setShowMilestonesPicker(false)}
      />

      <CropManagementSheet
        visible={showCropManagementSheet}
        onClose={() => setShowCropManagementSheet(false)}
        onNavigateToInputManagement={onNavigateToInputManagement}
        onNavigateToSoilManagement={onNavigateToSoilManagement}
        onNavigateToPestManagement={onNavigateToPestManagement}
      />
    </SafeAreaView>
  );
}

/** The crop thumbnail in the Upcoming Harvest header card. */

const TIP_ICON_SIZE = spacing.xl + spacing.md;

/** Height of the picture area on a home Active Crops card, and the room kept above and below the cut-out. */
const CROP_CARD_IMAGE_HEIGHT = 104;
const CROP_PICTURE_INSET = 8;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: P.lightSurfaceAlt },
  scrollContent: { paddingBottom: 20 },
  skeletonContainer: { padding: 20, gap: 12 },
  skeletonItem: { borderRadius: 8 },
  skeletonCard: { borderRadius: 16, marginTop: 8 },

  headerBackground: {
    backgroundColor: P.deepGreen,
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 36,
  },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  profileImageContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.white,
    overflow: 'hidden',
    backgroundColor: P.green200,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileAvatarInitials: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.deepGreen,
  },
  profileImagePlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: P.green200,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileImageText: {
    fontSize: typography.title,
    fontWeight: 'bold',
    color: P.deepGreen,
  },
  greetingText: {
    color: P.green200,
    fontSize: typography.body,
  },
  nameText: {
    color: colors.white,
    fontSize: typography.title,
    fontWeight: 'bold',
  },
  nameSuffixText: {
    color: colors.white,
    fontSize: typography.bodySmall,
    fontWeight: '400',
    opacity: 0.75,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  notificationDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: P.redAccent200,
    borderWidth: 1.5,
    borderColor: P.deepGreen,
  },
  // Design 2026-12-23: three cards in a row, the harvest card a little wider (5 : 4 : 4) because it carries the
  // crop picture. flexBasis 0 makes the split exact whatever the text inside, and 'stretch' makes them one
  // height. Negative horizontal margin gives the three cards slightly more width so "Earned This Month" stays readable.
  headerCardsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  headerMiniCard: {
    flex: 4,
    flexBasis: 0,
    minHeight: 96,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xsSm,
    borderRadius: radius.xl,
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
    overflow: 'hidden',
  },
  headerMiniCardWide: {
    flex: 5,
  },
  miniCardLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs - 1,
    width: '100%',
  },
  miniCardTitle: {
    flex: 1,
    flexShrink: 1,
    color: colors.white,
    fontSize: typography.caption,
    lineHeight: MINI_LABEL_LINE,
    letterSpacing: -0.2,
    fontWeight: weights.medium,
  },
  miniCardValue: {
    width: '100%',
    marginTop: spacing.xsSm,
    color: colors.white,
    fontSize: typography.title,
    lineHeight: typography.title + spacing.xs,
    fontWeight: weights.bold,
  },
  // The crop name is one step below currency numerals.
  miniCardValueName: {
    fontSize: typography.title - 2,
  },
  miniCardChip: {
    marginTop: spacing.xs,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: P.greenPaleBg,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.xsSm,
    paddingVertical: spacing.xs / 2,
  },
  // Cards without a sub-caption anchor their pill along the bottom edge so every card finishes cleanly.
  miniCardChipBottom: {
    marginTop: 'auto',
  },
  miniCardChipNegative: {
    backgroundColor: P.palePinkBg,
  },
  miniCardChipNeutral: {
    backgroundColor: P.lightGreen50,
  },
  miniCardChipText: {
    flexShrink: 1,
    color: P.deepGreen,
    fontSize: typography.caption,
    lineHeight: MINI_LABEL_LINE,
    fontWeight: weights.bold,
  },
  miniCardChipTextNegative: {
    color: colors.danger,
  },
  miniCardCaption: {
    marginTop: spacing.xs / 2,
    color: colors.white,
    opacity: 0.85,
    fontSize: typography.caption,
    lineHeight: typography.caption + spacing.xs / 2,
  },
  // BR-07 "Today's max price" row: one white line under the weather card, same card language as the grid.
  maxPriceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH_TARGET + spacing.lg,
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  maxPriceIcon: {
    backgroundColor: P.paleMintBg,
    marginBottom: 0,
  },
  maxPriceText: {
    flex: 1,
    minWidth: 0,
  },
  maxPriceLabel: {
    fontSize: typography.bodySmall,
    color: P.grey600,
  },
  maxPriceCrop: {
    fontSize: typography.body,
    fontWeight: weights.bold,
    color: P.grey900,
  },
  maxPriceValue: {
    fontSize: typography.bodyLarge,
    fontWeight: weights.bold,
    color: colors.brandGreen,
  },

  mainContent: {
    paddingHorizontal: 20,
    marginTop: -20,
    gap: 20,
  },

  alertCard: {
    backgroundColor: P.orange50,
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    gap: 12,
    borderWidth: 1,
    borderColor: P.orange100,
  },
  alertContent: {
    flex: 1,
  },
  alertTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: 'bold',
    color: P.orange900,
    marginBottom: 4,
  },
  alertMessage: {
    fontSize: typography.body,
    color: P.orange900,
    marginBottom: 8,
    lineHeight: 18,
  },
  alertAction: {
    fontSize: typography.body,
    fontWeight: 'bold',
    color: P.deepOrange800,
  },

  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
  },
  gridCard: {
    width: '48%',
    backgroundColor: 'white',
    borderRadius: 16,
    padding: 16,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
    position: 'relative',
  },
  gridIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  badgeContainer: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: P.redAccent200,
    width: 20,
    height: 20,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: {
    color: 'white',
    fontSize: typography.caption,
    fontWeight: 'bold',
  },
  gridTitle: {
    fontSize: typography.body,
    fontWeight: 'bold',
    color: P.grey900,
    marginBottom: 4,
  },
  gridSubtitle: {
    fontSize: typography.bodySmall,
    color: P.grey600,
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
  sectionTitle: {
    fontSize: typography.title,
    fontWeight: 'bold',
    color: P.grey900,
  },
  viewAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.brandGreen,
    backgroundColor: P.white,
  },
  viewAllText: {
    fontSize: typography.bodySmall,
    color: colors.brandGreen,
    fontWeight: 'bold',
  },
  cropsScroll: {
    marginHorizontal: -20,
  },
  cropsEmptyState: {
    marginVertical: spacing.xs,
  },
  cropsScrollContent: {
    paddingHorizontal: 20,
    paddingVertical: 4,
  },
  cropCard: {
    width: 176,
    backgroundColor: P.white,
    borderRadius: radius.xl,
    marginRight: spacing.md,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: P.twGray100,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  // The picture sits on its own softly tinted, rounded tile inset in the card, so the card reads as
  // picture / text / progress rather than a photo bleeding to the edge.
  cropImagePlaceholder: {
    height: CROP_CARD_IMAGE_HEIGHT,
    width: '100%',
    borderRadius: radius.lg,
    backgroundColor: P.lightGreen50,
    overflow: 'hidden',
  },
  // The crop picture is a transparent cut-out: shown whole (contain) with a little room above and below it.
  cropPictureContain: {
    height: CROP_CARD_IMAGE_HEIGHT - CROP_PICTURE_INSET * 2,
    marginVertical: CROP_PICTURE_INSET,
    borderRadius: radius.lg,
  },
  cropSkeleton: {
    marginRight: spacing.md,
  },
  cropsStatusText: {
    fontSize: typography.body,
    color: P.twGray500,
    paddingVertical: 12,
  },
  cropInfo: {
    paddingHorizontal: spacing.xs,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  cropName: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
    marginBottom: spacing.xs / 2,
    letterSpacing: -0.2,
  },
  // Owner 2026-12-14: a planned card's name line carries the Crop Milestones picker's "Planned" pill.
  cropNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // flexShrink: a long crop name wraps before it pushes the pill out of the card.
  cropNameBesidePill: {
    flexShrink: 1,
  },
  // Same pill as CropMilestonesPickerModal's statusPill (planned blue, token spacing and radius).
  cropStatusPill: {
    marginLeft: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: P.blue50,
  },
  cropStatusPillText: {
    fontSize: typography.caption,
    fontWeight: '700',
    color: P.blue700,
  },
  cropDetail: {
    fontSize: typography.bodySmall,
    color: P.twGray500,
    marginBottom: spacing.sm,
  },
  cropHarvest: {
    fontSize: typography.bodySmall,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  progressBarBg: {
    height: spacing.xs + 2,
    backgroundColor: P.twGray100,
    borderRadius: radius.pill,
    width: '100%',
    overflow: 'hidden',
  },
  progressBarFill: {
    height: spacing.xs + 2,
    borderRadius: radius.pill,
  },

  actionButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  actionButton: {
    flex: 1,
    backgroundColor: 'white',
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    marginHorizontal: 4,
    shadowColor: P.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  actionButtonIcon: {
    marginBottom: 8,
  },
  actionButtonText: {
    fontSize: typography.bodySmall,
    fontWeight: 'bold',
    color: P.grey900,
  },

  tipPage: {
    justifyContent: 'flex-start',
  },
  tipCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.brandGreenLight,
    borderRadius: 16,
    padding: 20,
    marginBottom: 0,
  },
  tipDots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  tipDot: {
    width: spacing.xs + 2,
    height: spacing.xs + 2,
    borderRadius: (spacing.xs + 2) / 2,
    backgroundColor: P.grey300,
  },
  tipDotActive: {
    backgroundColor: colors.brandGreen,
  },
  tipBody: {
    flex: 1,
  },
  tipPicture: {
    width: TIP_ICON_SIZE + spacing.xl,
    height: TIP_ICON_SIZE + spacing.xl,
    borderRadius: radius.lg,
    backgroundColor: colors.white,
  },
  tipBadge: {
    backgroundColor: colors.brandGreen,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginBottom: 12,
  },
  tipBadgeText: {
    color: 'white',
    fontSize: typography.caption,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  tipTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: 'bold',
    color: P.deepGreen,
    marginBottom: 8,
  },
  tipText: {
    fontSize: typography.body,
    color: colors.brandGreen,
    lineHeight: 20,
  },

  /* Search Modal Styles */
  searchModalScreen: {
    flex: 1,
    backgroundColor: P.lightSurfaceAlt,
  },
  searchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray200,
    gap: 12,
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: P.twGray100,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: P.twGray900,
    fontSize: typography.bodyLarge,
    paddingVertical: 0,
  },
  searchCancelBtn: {
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  searchCancelText: {
    color: colors.brandGreen,
    fontSize: typography.bodyLarge,
    fontWeight: '600',
  },
  searchSuggestionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: P.twGray100,
  },
  searchSuggestionsLabel: {
    fontSize: typography.body,
    color: P.twGray500,
    fontWeight: '600',
    marginRight: 8,
  },
  searchPillsContainer: {
    gap: 8,
    paddingRight: 16,
  },
  searchPill: {
    backgroundColor: P.twGreen50,
    borderWidth: 1,
    borderColor: P.twGreen100,
    borderRadius: 16,
    paddingVertical: 5,
    paddingHorizontal: 12,
  },
  searchPillText: {
    color: colors.brandGreen,
    fontSize: typography.body,
    fontWeight: '600',
  },
  searchResultsList: {
    padding: 16,
    gap: 10,
  },
  searchResultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: P.twGray200,
    gap: 12,
  },
  searchResultIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchResultContent: {
    flex: 1,
  },
  searchResultTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  searchResultTitle: {
    fontSize: typography.bodyLarge,
    fontWeight: '700',
    color: P.twGray900,
  },
  searchCategoryBadge: {
    backgroundColor: P.twGray100,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  searchCategoryText: {
    fontSize: typography.caption,
    fontWeight: '600',
    color: P.twGray600,
  },
  searchResultSubtitle: {
    fontSize: typography.body,
    color: P.twGray500,
  },
});
